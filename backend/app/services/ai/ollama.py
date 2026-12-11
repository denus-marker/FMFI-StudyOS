"""Loopback-only Ollama adapter. No pulls, remote providers or tool execution."""

import asyncio
import json
import time
from typing import Protocol

import httpx
import numpy as np


class AIError(Exception):
    pass


class AIProvider(Protocol):
    async def health(self) -> dict: ...
    async def embed(self, texts: list[str]) -> list[list[float]]: ...
    async def chat(
        self, messages: list[dict], *, temperature: float, response_schema: dict | None = None
    ) -> str: ...


def model_entry(models, name):
    aliases = {name, name if ":" in name else name + ":latest"}
    return next((m for m in models if m.get("name") in aliases), None)


def local_entry(entry):
    return entry and not entry.get("remote_host") and "cloud" not in entry["name"].casefold()


class OllamaProvider:
    def __init__(self, settings):
        self.settings = settings
        self.on_progress = None

    def client(self, timeout=None):
        return httpx.AsyncClient(
            base_url=self.settings.ollama_base_url,
            timeout=httpx.Timeout(timeout or self.settings.ai_timeout_seconds, connect=3),
            trust_env=False,
            follow_redirects=False,
        )

    async def health(self):
        try:
            async with self.client(3) as client:
                response = await client.get("/api/tags")
                self.check(response)
                models = response.json()["models"]
                if not isinstance(models, list) or any(
                    not isinstance(m, dict) or not isinstance(m.get("name"), str) for m in models
                ):
                    raise ValueError("Malformed model list")
            chat = model_entry(models, self.settings.chat_model)
            embed = model_entry(models, self.settings.embed_model)
            return {
                "available": True,
                "models": models,
                "chat_model": self.settings.chat_model,
                "embed_model": self.settings.embed_model,
                "chat_ready": bool(local_entry(chat)),
                "embed_ready": bool(local_entry(embed)),
                "message": "Ollama доступна. Модели скачиваются только вручную.",
            }
        except (httpx.HTTPError, ValueError, KeyError, AIError):
            return {
                "available": False,
                "models": [],
                "chat_ready": False,
                "embed_ready": False,
                "chat_model": self.settings.chat_model,
                "embed_model": self.settings.embed_model,
                "message": "Ollama недоступна. Запустите Ollama; PDF и поиск по словам работают.",
            }

    @staticmethod
    def check(response):
        if response.is_success:
            return
        if response.status_code == 404:
            raise AIError("Модель не установлена или удалена. Проверьте модели в настройках.")
        if response.status_code in (500, 503):
            raise AIError(
                "Ollama не смогла запустить модель: возможно, не хватает памяти. "
                "Выберите меньшую модель и повторите запрос."
            )
        raise AIError(f"Ошибка Ollama HTTP {response.status_code}. Проверьте локальный сервер.")

    async def embed(self, texts):
        try:
            async with self.client() as client:
                response = await client.post(
                    "/api/embed",
                    json={
                        "model": self.settings.embed_model,
                        "input": texts,
                        "truncate": False,
                        "keep_alive": 0,
                    },
                )
                self.check(response)
                result = response.json()["embeddings"]
            matrix = np.asarray(result, dtype=np.float32)
            if (
                matrix.ndim != 2
                or len(matrix) != len(texts)
                or not 1 <= matrix.shape[1] <= 8192
                or not np.isfinite(matrix).all()
                or (np.linalg.norm(matrix, axis=1) == 0).any()
            ):
                raise ValueError("Invalid vectors")
            return result
        except httpx.HTTPError as error:
            raise AIError(
                "Нет ответа от Ollama при создании embeddings. Повторите после запуска."
            ) from error
        except (KeyError, ValueError, TypeError) as error:
            raise AIError("Embedding-модель вернула некорректные векторы.") from error

    async def chat(self, messages, *, temperature=0.2, response_schema=None):
        try:
            async with asyncio.timeout(self.settings.ai_timeout_seconds):
                return await self._chat(
                    messages, temperature=temperature, response_schema=response_schema
                )
        except TimeoutError as error:
            raise AIError(
                "Истёк тайм-аут генерации. Выберите меньшую модель или повторите запрос."
            ) from error

    async def _chat(self, messages, *, temperature=0.2, response_schema=None):
        content = ""
        last_progress = 0
        try:
            async with self.client() as client:
                async with client.stream(
                    "POST",
                    "/api/chat",
                    json={
                        "model": self.settings.chat_model,
                        "messages": messages,
                        "format": response_schema or "json",
                        "think": False,
                        "stream": True,
                        "keep_alive": 0,
                        "options": {
                            "temperature": temperature,
                            "num_ctx": 8192,
                            "num_predict": 2200,
                        },
                    },
                ) as response:
                    if not response.is_success:
                        await response.aread()
                        self.check(response)
                    done = False
                    async for line in response.aiter_lines():
                        if not line:
                            continue
                        item = json.loads(line)
                        if item.get("error"):
                            raise AIError("Ошибка генерации Ollama. Проверьте модель и память.")
                        content += item.get("message", {}).get("content", "")
                        now = time.monotonic()
                        if self.on_progress and now - last_progress >= 0.5:
                            self.on_progress(len(content))
                            last_progress = now
                        if len(content) > 80000:
                            raise AIError("Ответ модели превысил безопасный размер.")
                        if item.get("done"):
                            done = True
                            break
                    if not done or not content.strip():
                        raise AIError("Ollama не завершила ответ. Повторите запрос.")
            return content
        except httpx.HTTPError as error:
            raise AIError(
                "Ollama недоступна или истёк тайм-аут генерации. Повторите запрос."
            ) from error
        except (ValueError, TypeError) as error:
            raise AIError("Ollama вернула повреждённый поток ответа.") from error

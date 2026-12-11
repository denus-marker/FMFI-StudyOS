from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")

    app_host: Literal["127.0.0.1"] = "127.0.0.1"
    app_port: int = Field(default=8765, ge=1024, le=65535)
    data_dir: Path = Path.home() / "Library/Application Support/FMFI-StudyOS"
    ollama_base_url: str = "http://127.0.0.1:11434"
    chat_model: str = "qwen3:4b"
    embed_model: str = "embeddinggemma"
    default_ui_language: str = "ru"
    default_study_language: Literal["sk", "ru", "uk", "en"] = "sk"
    tz: Literal["Europe/Bratislava"] = "Europe/Bratislava"
    offline_mode: Literal[True] = True
    max_upload_mb: int = 100
    ai_timeout_seconds: int = Field(default=180, ge=5, le=900)
    auto_embed: bool = True

    @field_validator("ollama_base_url")
    @classmethod
    def loopback_ollama(cls, value):
        parsed = urlsplit(value)
        if (
            parsed.scheme != "http"
            or parsed.hostname not in ("127.0.0.1", "localhost")
            or parsed.username
            or parsed.password
            or parsed.path not in ("", "/")
            or parsed.query
            or parsed.fragment
        ):
            raise ValueError("Ollama должна работать по HTTP на localhost, без proxy/облака.")
        return value.rstrip("/")

    @property
    def resolved_data_dir(self) -> Path:
        return self.data_dir.expanduser().resolve()

    @property
    def database_path(self) -> Path:
        return self.resolved_data_dir / "studyos.sqlite3"

"""Opt-in real Ollama integration. No mocks, no download, temporary database only."""

import io
import json
import os
import time

import pytest
from fastapi.testclient import TestClient
from langdetect import detect
from reportlab.pdfgen.canvas import Canvas
from sqlalchemy import select
from sqlalchemy.orm import Session
from test_documents import complete

from app.core.config import Settings
from app.main import create_app
from app.models import Chunk


@pytest.mark.skipif(
    os.environ.get("RUN_OLLAMA_INTEGRATION") != "1",
    reason="Real Ollama integration is opt-in; requires downloaded local models",
)
def test_real_ollama_explain_rag_and_persistence(tmp_path):
    config = Settings(
        data_dir=tmp_path / "real-ai-data", auto_embed=False, ai_timeout_seconds=180, _env_file=None
    )
    app = create_app(config)
    headers = {"X-StudyOS-Client": "local"}
    report = {"provider": "real Ollama HTTP", "models": {}, "checks": []}

    def wait(client, id):
        for _ in range(800):
            job = client.get(f"/api/v1/jobs/{id}").json()
            if job["status"] in ("complete", "failed", "cancelled"):
                assert job["status"] == "complete", job
                return job
            time.sleep(0.25)
        pytest.fail("Real model job timeout")

    with TestClient(app, base_url="http://127.0.0.1", headers=headers) as client:
        health = client.get("/api/v1/health/ai").json()
        assert health["available"] and health["chat_ready"] and health["embed_ready"], health
        report["models"] = {m["name"]: m.get("digest") for m in health["models"]}
        subject = client.post("/api/v1/subjects", json={"name": "Real Ollama integration"}).json()
        output = io.BytesIO()
        canvas = Canvas(output, invariant=1)
        pages = [
            (
                "Spanning Tree Protocol (STP) prevents Layer 2 switching loops by creating "
                "a loop-free logical tree. Redundant paths are blocked, not physically removed."
            ),
            (
                "STP elects a root bridge using the lowest bridge ID. Switches exchange "
                "Bridge Protocol Data Units (BPDUs). Root ports choose the lowest path cost "
                "to the root bridge."
            ),
            (
                "If an active link fails, STP can activate a redundant path. "
                "Blocking redundant switch ports prevents broadcast storms "
                "and duplicate Ethernet frames."
            ),
        ]
        for text in pages:
            for i, start in enumerate(range(0, len(text), 85)):
                canvas.drawString(40, 760 - i * 24, text[start : start + 85])
            canvas.showPage()
        canvas.save()
        doc = client.post(
            "/api/v1/documents",
            data={"subject_id": subject["id"]},
            files={"file": ("STP-real.pdf", output.getvalue(), "application/pdf")},
        ).json()["document"]
        assert complete(client, doc["id"])["status"] == "ready"
        index = client.post(f"/api/v1/documents/{doc['id']}/index").json()
        wait(client, index["job_id"])
        assert client.get(f"/api/v1/documents/{doc['id']}/index").json()["embedded"] == 3
        with Session(app.state.engine) as db:
            stored = [
                (c.id, c.embedding_model, c.embedding_blob)
                for c in db.scalars(select(Chunk).order_by(Chunk.id))
            ]
        report["checks"].append("3 pages extracted and real embeddinggemma vectors saved")
        explanation = client.post(
            "/api/v1/explanations",
            json={
                "document_id": doc["id"],
                "page_from": 1,
                "page_to": 3,
                "language": "sk",
                "level": "simple",
            },
        ).json()
        job = wait(client, explanation["job_id"])
        saved = client.get(f"/api/v1/explanations/{job['result_json']['explanation_id']}").json()
        assert not saved["insufficient_evidence"], saved
        assert saved["source_refs_json"] and all(
            1 <= c["page"] <= 3 and c["document_id"] == doc["id"] for c in saved["source_refs_json"]
        )
        assert (
            "## Hlavná myšlienka" in saved["content"] and "## Kontrolné otázky" in saved["content"]
        )
        assert detect(saved["content"]) == "sk", saved["content"]
        report["explanation"] = saved["content"]
        report["citations"] = saved["source_refs_json"]
        report["checks"].append("Qwen3 4B explained pages 1–3 in Slovak with checked citations")
        thread = client.post(
            "/api/v1/chats", json={"scope_type": "document", "scope_id": doc["id"]}
        ).json()
        question = client.post(
            f"/api/v1/chats/{thread['id']}/messages",
            json={
                "content": "What is the purpose of STP and why are redundant ports blocked?",
                "language": "sk",
                "level": "simple",
            },
        ).json()
        wait(client, question["job_id"])
        messages = client.get(f"/api/v1/chats/{thread['id']}/messages").json()
        assert len(messages) == 2 and messages[-1]["citations_json"]
        assert not messages[-1]["insufficient_evidence"]
        report["rag_answer"] = messages[-1]["content"]
        report["checks"].append("real hybrid RAG and cited Qwen3 answer")
        absent = client.post(
            f"/api/v1/chats/{thread['id']}/messages",
            json={
                "content": "Explain quantum chromodynamics using these lectures.",
                "language": "sk",
                "level": "simple",
            },
        ).json()
        wait(client, absent["job_id"])
        missing = client.get(f"/api/v1/chats/{thread['id']}/messages").json()[-1]
        assert missing["insufficient_evidence"] and not missing["citations_json"], missing
        report["checks"].append("unrelated quantum question declined without citations")
    with TestClient(create_app(config), base_url="http://127.0.0.1", headers=headers) as client:
        assert len(client.get(f"/api/v1/chats/{thread['id']}/messages").json()) == 4
        assert (
            client.get(f"/api/v1/explanations/{saved['id']}").json()["content"] == saved["content"]
        )
        with Session(client.app.state.engine) as db:
            assert [
                (c.id, c.embedding_model, c.embedding_blob)
                for c in db.scalars(select(Chunk).order_by(Chunk.id))
            ] == stored
        report["checks"].append("restart retained exact vector bytes, chat and explanation")
    report_path = os.environ.get("OLLAMA_TEST_REPORT")
    if report_path:
        from pathlib import Path

        Path(report_path).write_text(json.dumps(report, ensure_ascii=False, indent=2))

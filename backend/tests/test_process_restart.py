"""Real production entry point and SQLite persistence across OS process restarts."""

import os
import socket
import subprocess
import time

import httpx
from test_documents import pdf_bytes

from app.core.config import ROOT


def test_production_process_restart(tmp_path, ollama_http_server):
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    env = {
        **os.environ,
        "DATA_DIR": str(tmp_path / "persistent-data"),
        "APP_PORT": str(port),
        "OPEN_BROWSER": "false",
        "OLLAMA_BASE_URL": ollama_http_server,
        "AUTO_EMBED": "false",
    }
    log_path = tmp_path / "server.log"

    def start():
        with log_path.open("a") as log:
            process = subprocess.Popen(
                [str(ROOT / "scripts/start.sh")], cwd=ROOT, env=env, stdout=log, stderr=log
            )
        for _ in range(150):
            if process.poll() is not None:
                raise AssertionError(log_path.read_text())
            try:
                if client.get("/api/v1/health").status_code == 200:
                    return process
            except httpx.TransportError:
                pass
            time.sleep(0.1)
        process.terminate()
        process.wait(timeout=10)
        raise AssertionError("Server did not start: " + log_path.read_text())

    with httpx.Client(
        base_url=f"http://127.0.0.1:{port}",
        timeout=1,
        trust_env=False,
        headers={"X-StudyOS-Client": "local"},
    ) as client:
        process = start()
        try:
            assert client.get("/").status_code == 200
            assert (
                client.get("/courses/direct-link").headers["content-type"].startswith("text/html")
            )
            subject = client.post("/api/v1/subjects", json={"name": "Restart test"}).json()
            task = client.post(
                "/api/v1/tasks",
                json={
                    "title": "Persistent deadline",
                    "subject_id": subject["id"],
                    "due_at": "2026-10-25T02:30:00+01:00",
                    "estimate_minutes": 30,
                },
            ).json()
            payload = pdf_bytes()
            imported = client.post(
                "/api/v1/documents",
                data={"subject_id": subject["id"]},
                files={"file": ("persist.pdf", payload, "application/pdf")},
            ).json()["document"]
            for _ in range(100):
                if client.get(f"/api/v1/documents/{imported['id']}").json()["status"] == "ready":
                    break
                time.sleep(0.1)
            thread = client.post(
                "/api/v1/chats", json={"scope_type": "document", "scope_id": imported["id"]}
            ).json()
            job = client.post(
                f"/api/v1/chats/{thread['id']}/messages", json={"content": "STP"}
            ).json()
            for _ in range(100):
                state = client.get(f"/api/v1/jobs/{job['job_id']}").json()
                if state["status"] in ("complete", "failed"):
                    break
                time.sleep(0.1)
            assert state["status"] == "complete", state
            conversation = client.get(f"/api/v1/chats/{thread['id']}/messages").json()
            assert len(conversation) == 2 and conversation[-1]["citations_json"]
        finally:
            process.terminate()
            process.wait(timeout=10)
        process = start()
        try:
            assert client.get(f"/api/v1/subjects/{subject['id']}").json()["name"] == "Restart test"
            saved = client.get(f"/api/v1/tasks/{task['id']}").json()
            assert saved["due_at"] == "2026-10-25T01:30:00Z"
            assert saved["estimate_minutes"] == 30
            assert client.get(f"/api/v1/documents/{imported['id']}/file").content == payload
            assert client.get("/api/v1/stats/overview").json()["active_tasks_count"] == 1
            assert client.get(f"/api/v1/chats/{thread['id']}/messages").json() == conversation
            assert client.get(f"/api/v1/documents/{imported['id']}/index").json()["embedded"] == 30
        finally:
            process.terminate()
            process.wait(timeout=10)

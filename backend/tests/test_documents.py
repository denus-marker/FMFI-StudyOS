import io
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw
from pypdf import PdfWriter
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen.canvas import Canvas
from sqlalchemy.orm import Session

from app.main import create_app
from app.models import Document, Job


def pdf_bytes(pages=30):
    output = io.BytesIO()
    canvas = Canvas(output, invariant=1)
    for n in range(1, pages + 1):
        canvas.drawString(
            60,
            750,
            f"Lecture page {n} needle{n}. Spanning tree protocol STP definition and practice.",
        )
        canvas.showPage()
    canvas.save()
    return output.getvalue()


def upload(client, content=None, name="lecture.pdf", subject=None):
    if subject is None:
        subject = client.post("/api/v1/subjects", json={"name": "PDF subject"}).json()["id"]
    return client.post(
        "/api/v1/documents",
        data={"subject_id": subject},
        files={
            "file": (name, pdf_bytes() if content is None else content, "application/octet-stream")
        },
    )


def complete(client, id):
    for _ in range(100):
        value = client.get("/api/v1/documents/" + id).json()
        if value["status"] in ("ready", "partial", "failed"):
            return value
        time.sleep(0.1)
    pytest.fail("Import did not complete")


def test_upload_search_pages_duplicate_reindex_and_notes(client, config):
    result = upload(client, name="../../real-lecture.bin")
    assert result.status_code == 202, result.text
    doc = result.json()["document"]
    id = doc["id"]
    assert doc["filename_original"] == "real-lecture.bin"
    assert complete(client, id)["status"] == "ready"
    assert client.get(f"/api/v1/documents/{id}/pages/12").json()["page_number"] == 12
    assert "needle12" in client.get(f"/api/v1/documents/{id}/pages/12").json()["text"]
    assert len(client.get(f"/api/v1/documents/{id}/pages?q=needle12").json()) == 1
    assert client.get(f"/api/v1/documents/{id}/pages/31").status_code == 404
    assert client.get(f"/api/v1/documents/{id}/file").content == pdf_bytes()
    same = upload(
        client,
        content=client.get(f"/api/v1/documents/{id}/file").content,
        subject=doc["subject_id"],
    )
    assert same.status_code == 200 and same.json()["duplicate"]
    client.patch(f"/api/v1/documents/{id}/pages/12", json={"studied": True})
    client.post(f"/api/v1/documents/{id}/reindex")
    assert complete(client, id)["status"] == "ready"
    assert client.get(f"/api/v1/documents/{id}/pages/12").json()["studied_at"]
    note = client.post(
        "/api/v1/notes",
        json={
            "subject_id": doc["subject_id"],
            "document_id": id,
            "page_number": 12,
            "title": "STP",
            "body_md": "<script>alert(1)</script>",
        },
    )
    assert note.status_code == 201, note.text
    assert client.delete(f"/api/v1/documents/{id}").status_code == 409
    assert client.delete(f"/api/v1/documents/{id}?confirm=true").status_code == 204
    assert not list((config.resolved_data_dir / "files").iterdir())
    saved = client.get("/api/v1/notes").json()[0]
    assert saved["source_deleted"] and saved["document_id"] is None
    assert client.get(f"/api/v1/documents/{id}/file").status_code == 404


@pytest.mark.parametrize("content", [b"", b"not PDF", b"%PDF-1.7\ncorrupt"])
def test_invalid_files_do_not_leave_files(client, config, content):
    result = upload(client, content)
    assert result.status_code == 422, result.text
    assert not list((config.resolved_data_dir / "files").iterdir())


def test_encrypted_and_page_limit(client):
    writer = PdfWriter()
    writer.add_blank_page(100, 100)
    writer.encrypt("secret")
    out = io.BytesIO()
    writer.write(out)
    assert upload(client, out.getvalue()).status_code == 422
    writer = PdfWriter()
    for _ in range(1001):
        writer.add_blank_page(100, 100)
    out = io.BytesIO()
    writer.write(out)
    assert upload(client, out.getvalue()).status_code == 422


def test_size_limit(client, config):
    client.app.state.settings.max_upload_mb = 1
    assert upload(client, b"%PDF-" + b"x" * (1024 * 1024)).status_code == 413
    assert not list((config.resolved_data_dir / "files").iterdir())


def test_scanned_fallback_and_subject_deletion(client, config):
    image = Image.new("RGB", (800, 600), "white")
    ImageDraw.Draw(image).text((50, 50), "Scanned lecture image", fill="black")
    out = io.BytesIO()
    canvas = Canvas(out)
    canvas.drawImage(ImageReader(image), 20, 100, width=500, height=375)
    canvas.showPage()
    canvas.save()
    doc = upload(client, out.getvalue()).json()["document"]
    assert complete(client, doc["id"])["status"] == "partial"
    page = client.get(f"/api/v1/documents/{doc['id']}/pages/1").json()
    assert page["quality_status"] == "unreadable"
    assert page["has_images"] is True
    assert (
        client.delete(
            f"/api/v1/subjects/{doc['subject_id']}?confirm=true&mode=keep_tasks"
        ).status_code
        == 409
    )
    assert (
        client.delete(
            f"/api/v1/subjects/{doc['subject_id']}?confirm=true&mode=delete_all"
        ).status_code
        == 204
    )
    assert not list((config.resolved_data_dir / "files").iterdir())


def test_restart_recovers_queued_and_interrupted(config):
    with TestClient(
        create_app(config), base_url="http://127.0.0.1", headers={"X-StudyOS-Client": "local"}
    ) as client:
        doc = upload(client).json()["document"]
        assert complete(client, doc["id"])["status"] == "ready"
        original = client.get(f"/api/v1/documents/{doc['id']}/file").content
    with Session(client.app.state.engine) as db:
        value = db.get(Document, doc["id"])
        value.status = "extracting"
        job = Job(status="running", input_json={"document_id": doc["id"]})
        db.add(job)
        db.commit()
        job_id = job.id
    with TestClient(
        create_app(config), base_url="http://127.0.0.1", headers={"X-StudyOS-Client": "local"}
    ) as restarted:
        assert restarted.get("/api/v1/jobs/" + job_id).json()["status"] == "interrupted"
        assert restarted.get(f"/api/v1/documents/{doc['id']}/file").content == original
        restarted.post(f"/api/v1/documents/{doc['id']}/reindex")
        assert complete(restarted, doc["id"])["status"] == "ready"


def test_ocr_adapter_renders_real_pdf_page(tmp_path, monkeypatch):
    import subprocess

    from app.services import pdf_extract

    image = Image.new("RGB", (800, 600), "white")
    output = io.BytesIO()
    canvas = Canvas(output)
    canvas.drawImage(ImageReader(image), 20, 100, width=500, height=375)
    canvas.showPage()
    canvas.save()
    path = tmp_path / "scan.pdf"
    path.write_bytes(output.getvalue())
    monkeypatch.setattr(pdf_extract.shutil, "which", lambda _: "/fake/tesseract")

    def engine(args, **kwargs):
        if "--list-langs" in args:
            return subprocess.CompletedProcess(args, 0, "List:\nslk\neng\n", "")
        assert Path(args[1]).is_file()
        with Image.open(args[1]) as bitmap:
            assert max(bitmap.size) <= 2000
        return subprocess.CompletedProcess(
            args, 0, "Recognized lecture text with enough content for OCR.", ""
        )

    monkeypatch.setattr(pdf_extract.subprocess, "run", engine)
    page = pdf_extract.extract(path)[0]
    assert page["ocr_status"] == "done"
    assert page["quality_status"] == "ocr"


def test_real_100mb_upload_limit(client, config):
    payload = b"%PDF-1.7\n" + b"x" * (100 * 1024 * 1024)
    assert upload(client, payload).status_code == 413
    assert not list((config.resolved_data_dir / "files").iterdir())

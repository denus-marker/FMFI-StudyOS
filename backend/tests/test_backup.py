import io
from zipfile import ZipFile

from fastapi.testclient import TestClient
from test_practice import Teacher, generate

from app.main import create_app


def test_full_restore(client, config):
    client.app.state.ai_provider_factory = Teacher
    base = "/api/v1"

    def post(path, **kwargs):
        return client.post(base + path, **kwargs)

    quiz = generate(client)["result_json"]["quiz_id"]
    attempt = post("/quizzes/" + quiz + "/attempts").json()
    post("/attempts/" + attempt["id"] + "/submit", json={"answers": [[1]] * 5})
    subject = attempt["subject_id"]
    doc = attempt["document_id"]
    post("/notes", json={"title": "Test", "body_md": "# Notes", "subject_id": subject})
    post("/tasks", json={"title": "Task", "subject_id": subject, "due_at": "2027-01-03T11:00:00Z"})
    card = post(
        "/flashcards", json={"front": "=hello", "back": "world", "subject_id": subject}
    ).json()
    post("/flashcards/" + card["id"] + "/reviews", json={"rating": "Again"})
    result = post("/backup/export")
    assert result.status_code == 200, result.text[:100]
    archive = {"file": ("copy.zip", result.content)}
    assert post("/backup/reset", json={"phrase": "wrong", "confirm": True}).status_code == 409
    assert post("/backup/reset", json={"phrase": "RESET", "confirm": True}).status_code == 200
    assert not client.get(base + "/subjects").json()
    assert post("/backup/import", files=archive, data={"confirm": "wrong"}).status_code == 409
    preview = post("/backup/import", files=archive)
    assert preview.status_code == 200, preview.text
    assert all(v == 1 for v in preview.json()["counts"].values()), preview.json()
    assert not client.get(base + "/subjects").json()
    restored = post("/backup/import", files=archive, data={"confirm": preview.json()["token"]})
    assert restored.status_code == 200, restored.text
    assert len(list((config.resolved_data_dir / "backups").glob("before-*.zip"))) == 2
    assert "'=hello" in client.get(base + "/export/cards").text
    assert client.get(base + "/export/exams").json()["attempts"]
    with ZipFile(io.BytesIO(client.get(base + "/export/notes").content)) as z:
        assert b"# Notes" in z.read("note-1.md")
    with TestClient(create_app(config), base_url="http://127.0.0.1") as restarted:
        assert restarted.get(base + "/attempts").json()[0]["score"] == 100
        assert restarted.get(base + "/documents/" + doc + "/file").content.startswith(b"%PDF")
        assert restarted.get(base + "/flashcards").json()[0]["interval"] == 1
        assert restarted.get(base + "/tasks").json()[0]["due_at"].startswith("2027-01-03")
        assert restarted.get(base + "/documents/" + doc + "/pages?q=needle1").json()


def test_bad_archive_preserves_workspace(client):
    client.post("/api/v1/subjects", json={"name": "Keep"})
    good = client.post("/api/v1/backup/export").content
    for tamper in ("bad_checksum", "../evil", "corrupt"):
        buf = io.BytesIO()
        with ZipFile(io.BytesIO(good)) as src, ZipFile(buf, "w") as z:
            for name in src.namelist():
                value = src.read(name)
                if name.endswith("sqlite3") and tamper == "bad_checksum":
                    value += b"bad"
                z.writestr(name, value)
            if tamper == "../evil":
                z.writestr(tamper, b"bad")
        data = b"bad" if tamper == "corrupt" else buf.getvalue()
        response = client.post("/api/v1/backup/import", files={"file": ("copy.zip", data)})
        assert response.status_code == 422
        assert client.get("/api/v1/subjects").json()[0]["name"] == "Keep"

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


def create_subject(client, **fields):
    response = client.post("/api/v1/subjects", json={"name": "Počítačové siete", **fields})
    assert response.status_code == 201, response.text
    return response.json()


def test_subject_crud_search_archive_and_restart(client, config):
    subject = create_subject(client, semester="ZS 2026", color="#334455", description="Лекции")
    path = f"/api/v1/subjects/{subject['id']}"
    result = client.patch(path, json={"name": "  Сети Číslo 1  ", "semester": None}).json()
    assert result["name"] == "Сети Číslo 1"
    assert result["semester"] is None
    assert len(client.get("/api/v1/subjects?q=СЕТИ čÍSLO").json()) == 1
    assert client.get("/api/v1/subjects?q=%").json() == []  # literal search, no SQL wildcards
    task = client.post(
        "/api/v1/tasks", json={"title": "Практика", "subject_id": subject["id"]}
    ).json()
    assert client.get(path).json()["task_count"] == 1
    client.patch(path, json={"archived": True})
    assert client.get("/api/v1/subjects").json() == []
    assert client.get("/api/v1/subjects?archived=true").json()[0]["id"] == subject["id"]
    with TestClient(
        create_app(config), base_url="http://127.0.0.1", headers={"X-StudyOS-Client": "local"}
    ) as restarted:
        assert restarted.get(path).json()["name"] == "Сети Číslo 1"
        assert restarted.get(path).json()["archived_at"] is not None
        assert restarted.get(f"/api/v1/tasks/{task['id']}").json()["subject_id"] == subject["id"]
        assert restarted.patch(path, json={"archived": False}).json()["archived_at"] is None
        assert len(restarted.get("/api/v1/subjects").json()) == 1


@pytest.mark.parametrize(
    "fields",
    [
        {"name": "  "},
        {"name": "a" * 201},
        {"color": "red"},
        {"color": "#abc"},
        {"semester": "a" * 101},
        {"unknown": 1},
    ],
)
def test_subject_validation(client, fields):
    response = client.post("/api/v1/subjects", json={"name": "Test", **fields})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


def test_patch_null_required_fields_and_missing_subject(client):
    subject = create_subject(client)
    for body in ({"name": None}, {"archived": None}, {"archived": "yes"}):
        assert client.patch(f"/api/v1/subjects/{subject['id']}", json=body).status_code == 422
    assert client.get(f"/api/v1/subjects/{uuid4()}").status_code == 404
    assert client.get("/api/v1/subjects/invalid").status_code == 422


def test_sort_subjects(client):
    create_subject(client, name="Zeta")
    create_subject(client, name="Alpha")
    assert [s["name"] for s in client.get("/api/v1/subjects").json()] == ["Alpha", "Zeta"]
    assert client.get("/api/v1/subjects?sort=oldest").json()[0]["name"] == "Zeta"
    assert client.get("/api/v1/subjects?sort=newest").json()[0]["name"] == "Alpha"


@pytest.mark.parametrize("mode", ["keep_tasks", "delete_all"])
def test_explicit_delete_modes_do_not_affect_other_subjects(client, mode):
    a, b = create_subject(client), create_subject(client, name="Other")
    task = client.post("/api/v1/tasks", json={"title": "A", "subject_id": a["id"]}).json()
    other = client.post("/api/v1/tasks", json={"title": "B", "subject_id": b["id"]}).json()
    path = f"/api/v1/subjects/{a['id']}"
    assert client.delete(path).status_code == 409
    assert client.delete(path + "?confirm=true").status_code == 409
    assert client.delete(path + "?mode=delete_all").status_code == 409
    assert client.get(path).status_code == 200
    assert client.delete(path + f"?confirm=true&mode={mode}").status_code == 204
    assert client.get(path).status_code == 404
    result = client.get(f"/api/v1/tasks/{task['id']}")
    if mode == "keep_tasks":
        assert result.status_code == 200
        assert result.json()["subject_id"] is None
        assert result.json()["subject_name"] is None
    else:
        assert result.status_code == 404
    assert client.get(f"/api/v1/tasks/{other['id']}").json()["subject_id"] == b["id"]

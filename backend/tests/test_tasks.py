from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


def create_task(client, **fields):
    response = client.post("/api/v1/tasks", json={"title": "Подготовить практику", **fields})
    assert response.status_code == 201, response.text
    return response.json()


def test_task_crud_utc_and_restart(client, config):
    task = create_task(
        client,
        due_at="2026-10-25T02:30:00+01:00",
        priority="high",
        estimate_minutes=45,
        description="Упражнения",
    )
    path = f"/api/v1/tasks/{task['id']}"
    assert task["due_at"] == "2026-10-25T01:30:00Z"
    patched = client.patch(path, json={"title": "Обновлено", "status": "in_progress"}).json()
    assert patched["status"] == "in_progress"
    assert patched["completed_at"] is None
    with TestClient(
        create_app(config), base_url="http://127.0.0.1", headers={"X-StudyOS-Client": "local"}
    ) as restarted:
        saved = restarted.get(path).json()
        assert saved["due_at"] == task["due_at"]
        assert saved["title"] == "Обновлено"
        assert saved["estimate_minutes"] == 45
        assert restarted.delete(path).status_code == 409
        assert restarted.delete(path + "?confirm=true").status_code == 204
        assert restarted.get(path).status_code == 404


def test_done_reopen_and_optional_fields(client):
    task = create_task(client, status="done", due_at="2026-10-26T09:00:00+01:00")
    path = f"/api/v1/tasks/{task['id']}"
    assert task["completed_at"] is not None
    assert (
        client.patch(path, json={"status": "done"}).json()["completed_at"] == task["completed_at"]
    )
    reopened = client.patch(
        path, json={"status": "todo", "due_at": None, "estimate_minutes": None}
    ).json()
    assert reopened["completed_at"] is None
    assert reopened["due_at"] is None
    assert reopened["estimate_minutes"] is None


@pytest.mark.parametrize(
    "fields",
    [
        {"title": "  "},
        {"due_at": "2026-10-25T02:30:00"},
        {"priority": "urgent"},
        {"status": "unknown"},
        {"estimate_minutes": 0},
        {"estimate_minutes": -1},
        {"estimate_minutes": 2.5},
        {"estimate_minutes": True},
        {"title": "x" * 201},
        {"unexpected": "value"},
    ],
)
def test_task_validation(client, fields):
    response = client.post("/api/v1/tasks", json={"title": "Valid", **fields})
    assert response.status_code == 422
    assert "fields" in response.json()["error"]["details"]


def test_task_reference_and_patch_validation(client):
    assert (
        client.post("/api/v1/tasks", json={"title": "X", "subject_id": str(uuid4())}).status_code
        == 404
    )
    task = create_task(client)
    path = f"/api/v1/tasks/{task['id']}"
    for key in ("title", "priority", "status"):
        assert client.patch(path, json={key: None}).status_code == 422
    assert client.get("/api/v1/tasks?view=invalid").status_code == 422


def test_filters_dst_boundaries_and_priority(client, monkeypatch):
    now = datetime(2026, 10, 25, 10, tzinfo=UTC)
    monkeypatch.setattr("app.services.planner.utcnow", lambda: now)
    values = [
        ("previous", "2026-10-24T21:59:59Z", "low", "todo"),
        ("first", "2026-10-24T22:00:00Z", "medium", "todo"),
        ("summer", "2026-10-25T02:30:00+02:00", "low", "todo"),
        ("winter", "2026-10-25T02:30:00+01:00", "high", "todo"),
        ("late", "2026-10-25T22:59:59Z", "medium", "todo"),
        ("tomorrow", "2026-10-25T23:00:00Z", "high", "in_progress"),
        ("week_end", "2026-10-31T23:00:00Z", "high", "todo"),
        ("completed", "2026-10-25T03:00:00Z", "high", "done"),
    ]
    for title, due, priority, status in values:
        create_task(client, title=title, due_at=due, priority=priority, status=status)
    create_task(client, title="undated")

    def titles(query):
        return [t["title"] for t in client.get("/api/v1/tasks?" + query).json()]

    assert titles("view=today") == ["first", "summer", "winter", "late"]
    assert titles("view=overdue") == ["previous", "first", "summer", "winter"]
    assert titles("view=week") == ["first", "summer", "winter", "late", "tomorrow"]
    assert titles("view=completed") == ["completed"]
    assert titles("view=active&sort=due")[-1] == "undated"
    assert titles("view=active&sort=priority")[:3] == ["winter", "tomorrow", "week_end"]
    assert titles("q=SUMMER") == ["summer"]


def test_subject_filter(client):
    a = client.post("/api/v1/subjects", json={"name": "A"}).json()
    b = client.post("/api/v1/subjects", json={"name": "B"}).json()
    create_task(client, title="One", subject_id=a["id"])
    create_task(client, title="Two", subject_id=b["id"])
    assert [t["title"] for t in client.get(f"/api/v1/tasks?subject_id={a['id']}").json()] == ["One"]

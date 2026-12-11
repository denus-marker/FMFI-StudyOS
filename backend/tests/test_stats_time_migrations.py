from datetime import UTC, datetime

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.db.base import Base
from app.db.session import make_engine, migrate
from app.services.time import day_bounds


@pytest.mark.parametrize("date,hours", [("2026-03-29", 23), ("2026-10-25", 25), ("2026-10-26", 24)])
def test_calendar_day_length_at_dst(date, hours):
    now = datetime.fromisoformat(date + "T12:00:00+00:00")
    start, end = day_bounds(now)
    assert (end - start).total_seconds() == hours * 3600
    assert start.tzinfo == UTC


def test_upgrade_m0_preserves_data_and_matches_models(config):
    engine = make_engine(config)
    migrate(engine, "0001")
    with engine.begin() as db:
        db.execute(
            text("INSERT INTO settings VALUES ('onboarding', :value)"),
            {"value": '{"completed":true}'},
        )
    migrate(engine)
    migrate(engine)
    with engine.connect() as db:
        assert db.execute(text("SELECT value_json FROM settings WHERE key='onboarding'")).scalar()
        assert db.execute(text("SELECT version_num FROM alembic_version")).scalar() == "0006"
        assert (
            compare_metadata(
                MigrationContext.configure(
                    db,
                    opts={
                        "include_object": lambda obj, name, type_, reflected, compare_to: (
                            not name.startswith(("document_search", "chunk_search"))
                        )
                    },
                ),
                Base.metadata,
            )
            == []
        )
    engine.dispose()


def test_dashboard_uses_saved_data_and_ignores_completed_deadlines(client, monkeypatch):
    now = datetime(2026, 10, 25, 10, tzinfo=UTC)
    monkeypatch.setattr("app.api.v1.stats.utcnow", lambda: now)
    empty = client.get("/api/v1/stats/overview").json()
    assert empty["subjects_count"] == 0
    assert empty["today_plan"] == []
    a = client.post("/api/v1/subjects", json={"name": "Subject"}).json()
    archived = client.post("/api/v1/subjects", json={"name": "Archive"}).json()
    client.patch(f"/api/v1/subjects/{archived['id']}", json={"archived": True})
    task = client.post(
        "/api/v1/tasks",
        json={"title": "Tomorrow", "subject_id": a["id"], "due_at": "2026-10-26T12:00:00+01:00"},
    ).json()
    client.post("/api/v1/tasks", json={"title": "Today", "due_at": "2026-10-25T20:00:00Z"})
    client.post("/api/v1/tasks", json={"title": "Overdue", "due_at": "2026-10-24T20:00:00Z"})
    overview = client.get("/api/v1/stats/overview").json()
    assert overview["subjects_count"] == 1
    assert overview["active_tasks_count"] == 3
    assert overview["deadlines_count"] == 3
    assert overview["today_count"] == 1
    assert overview["overdue_count"] == 1
    assert overview["today_plan"][0]["title"] == "Overdue"
    assert task["id"] in [t["id"] for t in overview["upcoming_deadlines"]]
    client.patch(f"/api/v1/tasks/{task['id']}", json={"status": "done"})
    updated = client.get("/api/v1/stats/overview").json()
    assert updated["active_tasks_count"] == 2
    assert updated["completed_tasks_count"] == 1
    assert task["id"] not in [t["id"] for t in updated["today_plan"]]
    assert task["id"] not in [t["id"] for t in updated["upcoming_deadlines"]]


def test_database_restricts_implicit_subject_delete(client):
    a = client.post("/api/v1/subjects", json={"name": "Subject"}).json()
    client.post("/api/v1/tasks", json={"title": "Keep", "subject_id": a["id"]})
    with client.app.state.engine.begin() as db:
        with pytest.raises(IntegrityError):
            db.execute(text("DELETE FROM subjects WHERE id=:id"), {"id": a["id"]})


def test_recent_activity_uses_persisted_rows_and_excludes_deleted_items(client):
    assert client.get("/api/v1/stats/overview").json()["recent_activity"] == []
    subject = client.post("/api/v1/subjects", json={"name": "Recent subject"}).json()
    task = client.post("/api/v1/tasks", json={"title": "Recent task"}).json()
    client.patch(f"/api/v1/tasks/{task['id']}", json={"title": "Updated task"})
    items = client.get("/api/v1/stats/overview").json()["recent_activity"]
    assert len(items) == 2
    assert items[0]["kind"] == "task"
    assert items[0]["task"]["title"] == "Updated task"
    assert datetime.fromisoformat(items[0]["updated_at"]) == datetime.fromisoformat(
        items[0]["task"]["updated_at"]
    )
    assert items[1]["subject"]["id"] == subject["id"]
    client.delete(f"/api/v1/tasks/{task['id']}?confirm=true")
    assert len(client.get("/api/v1/stats/overview").json()["recent_activity"]) == 1

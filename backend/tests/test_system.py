import pytest
from fastapi.testclient import TestClient
from sqlalchemy import inspect, text

from app.db.session import make_engine, migrate
from app.main import create_app


def test_health_and_empty_setup(client):
    assert client.get("/api/v1/health").json()["database"] == "ok"
    assert client.get("/api/v1/settings").json() == {"onboarding_completed": False}
    assert client.get("/api/v1/unknown").status_code == 404


def test_settings_survive_restart(client, config):
    assert client.patch("/api/v1/settings", json={"onboarding_completed": True}).status_code == 200
    with TestClient(create_app(config), base_url="http://127.0.0.1") as restarted:
        assert restarted.get("/api/v1/settings").json()["onboarding_completed"] is True


def test_csrf_and_rebinding_protection(client):
    response = client.patch(
        "/api/v1/settings",
        json={"onboarding_completed": True},
        headers={"Origin": "https://evil.example"},
    )
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "invalid_origin"
    assert client.get("/api/v1/health", headers={"Host": "evil.example"}).status_code == 400
    assert (
        client.options("/api/v1/settings", headers={"Origin": "https://evil.example"}).headers.get(
            "access-control-allow-origin"
        )
        is None
    )


def test_no_origin_requires_client_header(config):
    with TestClient(create_app(config), base_url="http://127.0.0.1") as client:
        assert (
            client.patch("/api/v1/settings", json={"onboarding_completed": True}).status_code == 403
        )


def test_migrations_are_repeatable(config):
    engine = make_engine(config)
    migrate(engine)
    migrate(engine)
    assert "settings" in inspect(engine).get_table_names()
    with engine.connect() as db:
        assert db.execute(text("PRAGMA foreign_keys")).scalar() == 1
    engine.dispose()


@pytest.mark.parametrize(
    "origin", ["http://[", "null", "http://127.0.0.1:9999", "https://evil.example"]
)
def test_invalid_origins_return_controlled_error(client, origin):
    response = client.patch(
        "/api/v1/settings", json={"onboarding_completed": True}, headers={"Origin": origin}
    )
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "invalid_origin"
    assert client.get("/api/v1/settings").json()["onboarding_completed"] is False


@pytest.mark.parametrize("host", ["evil@127.0.0.1", "localhost:not-a-port", "127.0.0.1:99999"])
def test_malformed_host_is_rejected(client, host):
    response = client.get("/api/v1/health", headers={"Host": host})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_host"

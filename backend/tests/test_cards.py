from datetime import datetime, timedelta

import pytest
from test_practice import Teacher, generate

from app.services.cards import schedule


@pytest.mark.parametrize(
    "rating,first,later", [("Again", 1, 1), ("Hard", 3, 4), ("Good", 7, 6), ("Easy", 14, 8)]
)
def test_schedule(rating, first, later):
    now = datetime.fromisoformat("2026-03-28T12:00:00+00:00")
    assert schedule(now, 0, rating)[0] == first
    assert schedule(now, 3, rating)[0] == later
    assert schedule(now, 0, "Again")[1] - now == timedelta(hours=23)
    fall = datetime.fromisoformat("2026-10-24T12:00:00+00:00")
    assert schedule(fall, 0, "Again")[1] - fall == timedelta(hours=25)


def test_cards(client):
    client.app.state.ai_provider_factory = Teacher
    assert generate(client, "cards")["result_json"]["count"] == 5
    url = "/api/v1/flashcards"
    original = client.get(url + "/due").json()[0]
    body = dict(subject_id=original["subject_id"], front="What?", back="Answer", tags=["tag"])
    c = client.post(url, json=body).json()
    path = url + "/" + c["id"]
    assert client.put(path, json={**body, "back": "Edited"}).json()["back"] == "Edited"
    assert client.post(path + "/reviews", json={"rating": "Again"}).json()["interval"] == 1
    assert client.post(path + "/reviews", json={"rating": "Again"}).status_code == 409
    assert len(client.get(path + "/reviews").json()) == 1
    assert client.get("/api/v1/stats/study").json()["due"] == 5
    assert client.delete(path).status_code == 409
    assert client.delete(path + "?confirm=true").status_code == 204


def test_focus_log_and_retry(client):
    endpoint = "/api/v1/stats/focus"
    payload = {"id": "629cabb7-78cc-48d0-bd82-17a382ebb0cb", "seconds": 80}
    assert client.get(endpoint).json()["seconds"] == 0
    assert client.post(endpoint, json={**payload, "seconds": 0}).status_code == 422
    for _ in range(2):
        assert client.post(endpoint, json=payload).json()["seconds"] == 80
    assert len(client.get(endpoint).json()["recent"]) == 1

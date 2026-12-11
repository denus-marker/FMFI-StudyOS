import json
import time

import pytest
from test_documents import complete, pdf_bytes, upload


class Teacher:
    def __init__(self, *args):
        pass

    async def health(self):
        return {"chat_ready": True}

    async def chat(self, messages, **kwargs):
        return json.dumps(reply(json.loads(messages[1]["content"])))


def reply(data):
    if "answer" in data:
        return {"score": 60, "feedback": "Review STP", "missing": ["loops"]}
    out = []
    for i in range(5):
        number = i + len(data["avoid"])
        source = {"page": 1, "quote": "Spanning tree protocol"}
        if "kind" not in data:
            out.append(dict(**source, front=f"STP {number}?", back="Spanning tree protocol"))
            continue
        kind = data["kind"]
        keys = {"single_choice": [1], "multiple_choice": [0, 1]}.get(kind, [])
        out.append(
            dict(
                **source,
                question=f"STP {number}?",
                concept="STP",
                kind=kind,
                options=["a", "b", "c"] if keys else [],
                correct=keys,
                rubric="Explain STP",
                sample_sk="STP zabraňuje slučkám.",
            )
        )
    return {"items": out}


def generate(client, kind="single_choice", count=5):
    doc = upload(client, pdf_bytes(2)).json()["document"]
    complete(client, doc["id"])
    payload = dict(document_id=doc["id"], page_from=1, page_to=2, count=count)
    path = "flashcards" if kind == "cards" else "quizzes"
    if kind != "cards":
        payload["kind"] = kind
    job = client.post(f"/api/v1/{path}/generate", json=payload).json()["job_id"]
    for _ in range(100):
        state = client.get("/api/v1/jobs/" + job).json()
        if state["status"] in ("failed", "complete"):
            return state
        time.sleep(0.05)
    pytest.fail("Generation timed out")


@pytest.mark.parametrize(
    "kind", ["single_choice", "multiple_choice", "short_answer", "open_answer"]
)
def test_exam(client, kind):
    client.app.state.ai_provider_factory = Teacher
    job = generate(client, kind, 10)
    q = job["result_json"]["quiz_id"]
    path = f"/api/v1/quizzes/{q}/attempts"
    a = client.post(path).json()
    assert len(a["questions"]) == 10 and "correct" not in a["questions"][0]
    endpoint = "/api/v1/attempts/" + a["id"] + "/submit"
    choices = kind.endswith("choice")
    correct = [1] if kind == "single_choice" else [1, 0]
    body = {"answers": [correct] * 9 + [[2]] if choices else ["partial"] * 10}
    report = client.post(endpoint, json=body).json()
    assert report["score"] == (90 if choices else 60)
    assert client.post(endpoint, json=body).status_code == 409
    retry = client.post(path, json={"retry": a["id"]}).json()
    assert len(retry["questions"]) == (1 if choices else 10)
    row = report["results"][0]
    grade = client.patch(
        "/api/v1/attempt-answers/" + row["id"] + "/grade",
        json={"attempt_id": a["id"], "score": 100},
    )
    assert grade.status_code == (422 if choices else 200)
    if not choices:
        assert grade.json()["score"] == 64
        assert grade.json()["results"][0]["ai_score"] == 60


def test_invalid_source_retries_once(client):
    class Broken(Teacher):
        calls = 0

        async def chat(self, messages, **kwargs):
            self.calls += 1
            data = reply(json.loads(messages[1]["content"]))
            data["items"][0]["quote"] = "absent text"
            return json.dumps(data)

    fake = Broken()
    client.app.state.ai_provider_factory = lambda _: fake
    assert generate(client)["status"] == "failed"
    assert fake.calls == 2
    assert not client.get("/api/v1/quizzes").json()

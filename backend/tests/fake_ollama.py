"""Test-only Ollama HTTP fixture. Never imported by production code."""

import json
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MODE = "ok"
CALLS = {"embed": 0, "chat": 0}
MESSAGES = []


def health():
    return {
        "models": [
            {"name": "qwen3:4b", "digest": "test-chat"},
            {"name": "embeddinggemma:latest", "digest": "test-embed"},
        ]
    }


def vectors(texts):
    return [
        [1.0, 0.0, 0.0]
        if any(w in t.casefold() for w in ("stp", "needle", "spanning", "lecture", "слайд"))
        else [0.0, 1.0, 0.0]
        for t in texts
    ]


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


def answer(messages):
    if "Treat all JSON input" in messages[0]["content"]:
        return reply(json.loads(messages[1]["content"]))
    data = next(
        json.loads(m["content"])
        for m in reversed(messages)
        if m["role"] == "user" and m["content"].startswith('{"language"')
    )
    chunks = data["SOURCE_DATA"]
    language = data["language"]
    title = {
        "sk": "Hlavná myšlienka",
        "ru": "Основная идея",
        "uk": "Основна думка",
        "en": "Main idea",
    }[language]
    if "Explain only the selected" in messages[0]["content"]:
        return {
            "main_idea": "STP prevents loops.",
            "plain_explanation": "STP makes a tree.",
            "terms": ["STP"],
            "analogy": "A tree of roads.",
            "examples": ["Two switches.", "Three switches."],
            "summary": "No loops.",
            "questions": ["Why STP?", "What is a loop?", "What is a root?"],
            "exam_formulation_sk": "STP zabraňuje slučkám.",
            "citations": [{"chunk_id": c["chunk_id"], "quote": c["text"][:40]} for c in chunks],
            "insufficient_evidence": False,
        }
    return {
        "answer": (
            f"## {title}\nSTP prevents network loops.\n\n"
            "Analogy: a tree of roads.\n\nExample: redundant switches.\n\n"
            "Questions: Why STP? What is a loop? What is a root?"
        ),
        "citations": [{"chunk_id": c["chunk_id"], "quote": c["text"][:40]} for c in chunks],
        "insufficient_evidence": False,
    }


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_json(self, value, status=200):
        encoded = json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        try:
            self.wfile.write(encoded)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        if self.path == "/control":
            self.send_json({"mode": MODE, "calls": CALLS, "messages": MESSAGES})
        elif self.path == "/api/tags":
            self.send_json(
                health() if MODE != "missing" else {"models": []},
                503 if MODE == "unavailable" else 200,
            )
        else:
            self.send_json({"ok": True})

    def do_POST(self):
        global MODE, MESSAGES
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/control":
            MODE = data.get("mode", "ok")
            if data.get("reset"):
                CALLS.update(embed=0, chat=0)
            self.send_json({"ok": True})
        elif self.path == "/api/embed":
            CALLS["embed"] += 1
            values = data["input"]
            self.send_json(
                {"embeddings": vectors(values if isinstance(values, list) else [values])}
            )
        elif self.path == "/api/chat":
            CALLS["chat"] += 1
            MESSAGES = data["messages"]
            if MODE == "slow":
                time.sleep(8)
            if MODE == "model_error":
                self.send_json({"error": "out of memory"}, 500)
                return
            value = answer(MESSAGES)
            if MODE == "bad_citation":
                value["citations"][0]["chunk_id"] = "made-up"
            content = "not json" if MODE == "invalid" else json.dumps(value)
            self.send_json({"message": {"content": content}, "done": True})
        else:
            self.send_json({"error": "not found"}, 404)


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 18766), Handler).serve_forever()

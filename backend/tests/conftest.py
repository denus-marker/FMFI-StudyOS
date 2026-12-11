import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


@pytest.fixture
def config(tmp_path):
    return Settings(
        data_dir=tmp_path / "data",
        auto_embed=False,
        ollama_base_url="http://127.0.0.1:1",
        _env_file=None,
    )


@pytest.fixture
def client(config):
    with TestClient(
        create_app(config), base_url="http://127.0.0.1", headers={"X-StudyOS-Client": "local"}
    ) as client:
        yield client


@pytest.fixture
def ollama_http_server():
    import threading
    from http.server import ThreadingHTTPServer

    from fake_ollama import Handler

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)

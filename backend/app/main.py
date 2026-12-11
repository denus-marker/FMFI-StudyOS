import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api.v1.ai import router as ai_router
from app.api.v1.backup import router as backup_router
from app.api.v1.cards import router as cards_router
from app.api.v1.documents import router as documents_router
from app.api.v1.exams import router as exams_router
from app.api.v1.stats import router as stats_router
from app.api.v1.subjects import router as subjects_router
from app.api.v1.system import router as system_router
from app.api.v1.tasks import router as tasks_router
from app.core.config import ROOT, Settings
from app.core.errors import error_response, register_errors
from app.core.security import LocalOriginMiddleware
from app.db.session import init_storage
from app.services.ai.config import provider
from app.services.ai.ollama import OllamaProvider
from app.services.library import recover, worker


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app):
        app.state.engine = init_storage(settings)
        recover(app)
        ai_status = await provider(app).health()
        logging.getLogger("uvicorn.error").info(
            "Local AI: %s · chat=%s · embeddings=%s",
            "Ollama available"
            if ai_status["available"]
            else "Ollama unavailable (offline features ready)",
            ai_status["chat_ready"],
            ai_status["embed_ready"],
        )
        task = asyncio.create_task(worker(app))
        try:
            yield
        finally:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task
            app.state.engine.dispose()

    app = FastAPI(
        title="FMFI StudyOS",
        version="1.0.0",
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url="/api/v1/openapi.json",
        # The locked FastAPI version has native OpenTelemetry; StudyOS keeps it off.
        telemetry={
            "tracing": False,
            "metrics": False,
            "logs": False,
            "operation_spans": False,
            "auto_configure": False,
        },
    )
    app.state.settings = settings
    app.state.ai_provider_factory = OllamaProvider
    register_errors(app)
    app.add_middleware(LocalOriginMiddleware)
    app.include_router(system_router, prefix="/api/v1")
    app.include_router(subjects_router, prefix="/api/v1")
    app.include_router(tasks_router, prefix="/api/v1")
    app.include_router(stats_router, prefix="/api/v1")

    app.include_router(documents_router, prefix="/api/v1")
    app.include_router(cards_router, prefix="/api/v1")
    app.include_router(backup_router, prefix="/api/v1")
    app.include_router(ai_router, prefix="/api/v1")
    app.include_router(exams_router, prefix="/api/v1")

    dist = ROOT / "frontend/dist"
    if (dist / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str, request: Request):
        if path.startswith("api/") or path.startswith("assets/"):
            return error_response(404, "not_found", "Маршрут не найден.")
        if not (dist / "index.html").is_file():
            return error_response(503, "frontend_missing", "Сначала выполните ./scripts/setup.sh")
        return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})

    return app


app = create_app()

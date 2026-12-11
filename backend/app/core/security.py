import re

from starlette.middleware.base import BaseHTTPMiddleware

from app.core.errors import error_response


class LocalOriginMiddleware(BaseHTTPMiddleware):
    """Require an explicit same-origin signal for writes; reject DNS rebinding."""

    async def dispatch(self, request, call_next):
        authority = request.headers.get("host", "")
        host = re.fullmatch(r"(?:127\.0\.0\.1|localhost)(?::([0-9]{1,5}))?", authority, re.I)
        if host is None or (host[1] is not None and not 1 <= int(host[1]) <= 65535):
            return error_response(
                400, "invalid_host", "Приложение доступно только через localhost."
            )
        if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
            origin = request.headers.get("origin")
            if origin:
                # Vite preserves its Host header while proxying to the API.
                # Compare the serialized origin, rejecting malformed URLs without parsing errors.
                if origin != f"http://{authority}":
                    return error_response(403, "invalid_origin", "Запрос с другого сайта запрещён.")
            elif request.headers.get("x-studyos-client") != "local":
                return error_response(
                    403, "csrf_required", "Отсутствует заголовок локального клиента."
                )
        # A restore requires an idle workspace. Exclude overlapping API writes and reads.
        state = request.app.state
        exclusive = request.url.path.startswith("/api/v1/backup/")
        active = getattr(state, "active_requests", 0)
        if getattr(state, "maintenance", False) or (exclusive and active):
            return error_response(409, "busy", "Дождитесь завершения других операций.")
        state.active_requests = active + 1
        state.maintenance = exclusive
        try:
            response = await call_next(request)
        finally:
            state.active_requests -= 1
            if exclusive:
                state.maintenance = False
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "same-origin"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data:; connect-src 'self'; object-src 'none'; "
            "base-uri 'self'; frame-ancestors 'none'"
        )
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

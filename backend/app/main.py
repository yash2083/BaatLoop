import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.health import router as health_router
from app.api.v1.router import api_router
from app.core.config import get_settings
from app.core.errors import install_error_handlers
from app.core.logging import configure_logging, request_id_var
from app.db.session import get_session_factory, init_db
from app.models.entities import Message


async def _recover_stale_messages() -> None:
    """Mark voice messages stuck mid-processing after a server restart as failed so Retry appears."""
    from sqlalchemy import update

    async with get_session_factory()() as db:
        await db.execute(
            update(Message)
            .where(Message.processing_status.in_(("queued", "transcribing", "translating", "generating_audio")))
            .values(processing_status="failed", failed_steps=["transcript", "translation", "audio"])
        )
        await db.commit()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    configure_logging()
    await init_db()
    await _recover_stale_messages()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        lifespan=lifespan,
        docs_url=None if settings.is_production else "/docs",
        redoc_url=None if settings.is_production else "/redoc",
        openapi_url=None if settings.is_production else "/openapi.json",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-Request-ID", "X-Next-Cursor"],
    )

    @app.middleware("http")
    async def attach_request_id(request: Request, call_next):
        req_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        token = request_id_var.set(req_id)
        try:
            response = await call_next(request)
            response.headers["X-Request-ID"] = req_id
            return response
        finally:
            request_id_var.reset(token)

    install_error_handlers(app)
    app.include_router(health_router)
    app.include_router(api_router, prefix=settings.api_prefix)
    return app


app = create_app()

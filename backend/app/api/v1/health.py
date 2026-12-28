from fastapi import APIRouter
from sqlalchemy import text

from app.core.config import get_settings
from app.db.session import get_session_factory

router = APIRouter()


@router.get("/health")
async def health() -> dict[str, object]:
    settings = get_settings()
    return {
        "status": "ok",
        "service": settings.app_name,
        "env": settings.app_env,
        "sarvamConfigured": settings.sarvam_configured,
        "storageBackend": settings.storage_backend,
        "features": {
            "provisionedModels": settings.enable_provisioned_models,
            "dubbing": settings.enable_dubbing,
            "voiceAgents": settings.enable_voice_agents,
            "managedAgents": settings.enable_managed_agents,
        },
    }


@router.get("/health/db")
async def health_db() -> dict[str, object]:
    """Safe database connectivity check — never exposes connection strings or credentials."""
    settings = get_settings()
    scheme = settings.database_url.split("://", 1)[0] if "://" in settings.database_url else "unknown"
    try:
        async with get_session_factory()() as db:
            await db.execute(text("select 1"))
        return {"ok": True, "scheme": scheme}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "scheme": scheme, "errorType": type(exc).__name__}

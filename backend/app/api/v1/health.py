from fastapi import APIRouter

from app.core.config import get_settings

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

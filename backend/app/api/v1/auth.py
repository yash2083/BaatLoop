from fastapi import APIRouter, Depends

from app.core.auth import AuthUser, get_current_user

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/session/verify")
async def verify_session(user: AuthUser = Depends(get_current_user)) -> dict[str, object]:
    return {
        "valid": True,
        "userId": user.id,
        "email": user.email,
        "displayName": user.display_name,
        "isDeveloper": user.is_developer,
    }

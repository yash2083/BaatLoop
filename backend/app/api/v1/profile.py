from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.errors import NotFoundError
from app.db.session import get_db
from app.models.entities import Profile
from app.schemas.api import ProfileOut, ProfilePatch

router = APIRouter(prefix="/profile", tags=["profile"])


@router.get("", response_model=ProfileOut)
async def get_profile(
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProfileOut:
    prof = await db.get(Profile, user.id)
    if prof is None:
        raise NotFoundError("Profile not found.")
    return ProfileOut(
        id=prof.id,
        display_name=prof.display_name,
        avatar_url=None,
        interface_language=prof.interface_language,
        preferred_spoken_language=prof.preferred_spoken_language,
    )


@router.patch("", response_model=ProfileOut)
async def update_profile(
    patch: ProfilePatch,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProfileOut:
    prof = await db.get(Profile, user.id)
    if prof is None:
        raise NotFoundError("Profile not found.")
    if patch.display_name is not None:
        prof.display_name = patch.display_name.strip()
    if patch.interface_language is not None:
        prof.interface_language = patch.interface_language
    if patch.preferred_spoken_language is not None:
        prof.preferred_spoken_language = patch.preferred_spoken_language
    await db.commit()
    await db.refresh(prof)
    return ProfileOut(
        id=prof.id,
        display_name=prof.display_name,
        avatar_url=None,
        interface_language=prof.interface_language,
        preferred_spoken_language=prof.preferred_spoken_language,
    )

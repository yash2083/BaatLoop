from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.core.auth import AuthUser, get_current_user
from app.core.errors import ValidationAppError
from app.services.sarvam.dubbing import DubbingService

router = APIRouter(prefix="/dubbing", tags=["dubbing"])


class DubJobIn(BaseModel):
    source_language: str = Field(alias="sourceLanguage")
    target_language: str = Field(alias="targetLanguage")
    media_url: str = Field(alias="mediaUrl")
    consented_ownership: bool = Field(alias="consentedOwnership")

    model_config = {"populate_by_name": True}


@router.post("/jobs")
async def create_dub_job(
    body: DubJobIn,
    _user: AuthUser = Depends(get_current_user),
) -> dict[str, str]:
    if not body.consented_ownership:
        raise ValidationAppError("You must confirm you own or have permission to localize this media.")
    return await DubbingService().submit_dub_job(
        source_language=body.source_language,
        target_language=body.target_language,
        media_url=body.media_url,
    )

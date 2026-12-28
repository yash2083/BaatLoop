from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.db.session import get_db
from app.models.entities import UserSettings
from app.schemas.api import NotificationOut, UserSettingsOut, UserSettingsPatch

router = APIRouter(tags=["settings"])


def _to_out(s: UserSettings) -> UserSettingsOut:
    return UserSettingsOut(
        default_outgoing_language=s.default_outgoing_language,
        translation_style=s.translation_style,  # type: ignore[arg-type]
        auto_translated_audio=s.auto_translated_audio,
        default_voice=s.default_voice,
        playback_speed=s.playback_speed,
        profile_visibility=s.profile_visibility,  # type: ignore[arg-type]
        notify_new_messages=s.notify_new_messages,
        notify_challenge=s.notify_challenge,
        quiet_hours_enabled=s.quiet_hours_enabled,
        quiet_from=s.quiet_from,
        quiet_to=s.quiet_to,
        track_connection_activity=bool(s.track_connection_activity),
        nudge_frequency=(s.nudge_frequency or "weekly"),  # type: ignore[arg-type]
    )


@router.get("/settings/privacy", response_model=UserSettingsOut)
async def get_privacy_settings(
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserSettingsOut:
    settings = await db.get(UserSettings, user.id)
    if settings is None:
        settings = UserSettings(user_id=user.id)
        db.add(settings)
        await db.commit()
    return _to_out(settings)


@router.patch("/settings/privacy", response_model=UserSettingsOut)
async def update_privacy_settings(
    patch: UserSettingsPatch,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserSettingsOut:
    settings = await db.get(UserSettings, user.id)
    if settings is None:
        settings = UserSettings(user_id=user.id)
        db.add(settings)
    for field, value in patch.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(settings, field, value)
    await db.commit()
    await db.refresh(settings)
    return _to_out(settings)


@router.get("/notifications", response_model=list[NotificationOut])
async def list_notifications(user: AuthUser = Depends(get_current_user)) -> list[NotificationOut]:
    _ = user
    return []

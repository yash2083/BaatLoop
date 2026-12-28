from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.errors import ForbiddenError
from app.db.base import utcnow
from app.db.session import get_db
from app.models.entities import ConsentRecord
from app.schemas.api import ConsentIn, VoiceAgentScheduleIn
from app.services.sarvam.voice_agents import VoiceAgentsService

router = APIRouter(prefix="/voice-agent", tags=["voice-agent"])


@router.get("/consent")
async def get_consent(
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, object]]:
    rows = (
        await db.execute(
            select(ConsentRecord)
            .where(ConsentRecord.user_id == user.id)
            .order_by(ConsentRecord.granted_at.desc())
        )
    ).scalars().all()
    latest: dict[str, ConsentRecord] = {}
    for row in rows:
        latest.setdefault(row.consent_type, row)
    return [
        {
            "consentType": ctype,
            "granted": rec.revoked_at is None,
            "grantedAt": rec.granted_at.isoformat(),
            "revokedAt": rec.revoked_at.isoformat() if rec.revoked_at else None,
            "scope": rec.scope,
        }
        for ctype, rec in latest.items()
    ]


@router.post("/consent")
async def update_consent(
    body: ConsentIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    existing = (
        await db.execute(
            select(ConsentRecord)
            .where(ConsentRecord.user_id == user.id, ConsentRecord.consent_type == body.consent_type)
            .order_by(ConsentRecord.granted_at.desc())
        )
    ).scalars().first()
    if body.granted:
        rec = ConsentRecord(user_id=user.id, consent_type=body.consent_type, scope=body.scope, revoked_at=None)
        db.add(rec)
        await db.commit()
        return {"consentType": body.consent_type, "granted": True, "grantedAt": rec.granted_at.isoformat()}
    if existing is not None:
        existing.revoked_at = utcnow()
        await db.commit()
    return {"consentType": body.consent_type, "granted": False, "revokedAt": utcnow().isoformat()}


@router.post("/schedule")
async def schedule_call(
    body: VoiceAgentScheduleIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    rec = (
        await db.execute(
            select(ConsentRecord)
            .where(
                ConsentRecord.user_id == user.id,
                ConsentRecord.consent_type == "voice_agent_calls",
                ConsentRecord.revoked_at.is_(None),
            )
        )
    ).scalars().first()
    if rec is None:
        raise ForbiddenError("Explicit opt-in consent is required before scheduling an AI check-in call.")
    return await VoiceAgentsService().schedule_checkin(
        user_id=user.id,
        language_code=body.language_code,
        scheduled_for=body.scheduled_for,
        prompt_note=body.prompt_note,
    )

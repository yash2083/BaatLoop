from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.errors import NotFoundError
from app.db.session import get_db
from app.models.entities import ChallengeCompletion, ChallengeEnrolment, Profile
from app.schemas.api import (
    ChallengeCompleteIn,
    ChallengeDayOut,
    ChallengeOut,
    ChallengePatchIn,
    ChallengeRestartIn,
    ChallengeSkipIn,
)
from app.services.access import require_circle_member
from app.services.challenge_data import CHALLENGE_DAYS

router = APIRouter(prefix="/challenge", tags=["challenge"])


async def _build_challenge_out(db: AsyncSession, enrolment: ChallengeEnrolment, user_id: str) -> ChallengeOut:
    completions = (
        await db.execute(
            select(ChallengeCompletion).where(ChallengeCompletion.enrolment_id == enrolment.id)
        )
    ).scalars().all()
    mine = {c.day_number: c for c in completions if c.user_id == user_id}
    participant_ids = {c.user_id for c in completions if c.status == "completed"}
    names: list[str] = []
    if participant_ids:
        names = list(
            (await db.execute(select(Profile.display_name).where(Profile.id.in_(participant_ids)))).scalars().all()
        )

    days: list[ChallengeDayOut] = []
    today_assigned = False
    for meta in CHALLENGE_DAYS:
        day_num = int(meta["day"])  # type: ignore[arg-type]
        entry = mine.get(day_num)
        if entry is not None:
            status = "completed" if entry.status == "completed" else "skipped"
            linked = entry.linked_conversation_id
        elif not today_assigned:
            status = "today"
            linked = None
            today_assigned = True
        else:
            status = "upcoming"
            linked = None
        days.append(
            ChallengeDayOut(
                day=day_num,
                title=str(meta["title"]),
                example=str(meta["example"]),
                status=status,  # type: ignore[arg-type]
                linked_conversation_id=linked,
            )
        )

    overall_status = enrolment.status
    if not today_assigned and overall_status == "active":
        overall_status = "completed"

    return ChallengeOut(
        enrolment_id=enrolment.id,
        circle_id=enrolment.circle_id,
        status=overall_status,  # type: ignore[arg-type]
        days=days,
        circle_moments=sum(1 for c in completions if c.status == "completed"),
        participant_names=[n or "Member" for n in names],
    )


async def _get_or_create_enrolment(db: AsyncSession, circle_id: str) -> ChallengeEnrolment:
    enrolment = (
        await db.execute(
            select(ChallengeEnrolment)
            .where(ChallengeEnrolment.circle_id == circle_id)
            .order_by(ChallengeEnrolment.created_at.desc())
        )
    ).scalars().first()
    if enrolment is None:
        enrolment = ChallengeEnrolment(circle_id=circle_id)
        db.add(enrolment)
        await db.commit()
        await db.refresh(enrolment)
    return enrolment


@router.get("", response_model=ChallengeOut)
async def get_challenge(
    circle_id: str = Query(alias="circleId"),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChallengeOut:
    await require_circle_member(db, circle_id, user.id)
    enrolment = await _get_or_create_enrolment(db, circle_id)
    return await _build_challenge_out(db, enrolment, user.id)


@router.post("", response_model=ChallengeOut)
async def start_or_restart_challenge(
    body: ChallengeRestartIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChallengeOut:
    circle_id = body.circle_id
    if not circle_id and body.enrolment_id:
        old = await db.get(ChallengeEnrolment, body.enrolment_id)
        if old is None:
            raise NotFoundError("Challenge not found.")
        circle_id = old.circle_id
    if not circle_id:
        raise NotFoundError("Circle not found.")
    await require_circle_member(db, circle_id, user.id)
    fresh = ChallengeEnrolment(circle_id=circle_id, status="active")
    db.add(fresh)
    await db.commit()
    await db.refresh(fresh)
    return await _build_challenge_out(db, fresh, user.id)


@router.post("/{enrolment_id}/complete", response_model=ChallengeOut)
async def complete_day(
    enrolment_id: str,
    body: ChallengeCompleteIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChallengeOut:
    enrolment = await db.get(ChallengeEnrolment, enrolment_id)
    if enrolment is None:
        raise NotFoundError("Challenge not found.")
    await require_circle_member(db, enrolment.circle_id, user.id)
    existing = (
        await db.execute(
            select(ChallengeCompletion).where(
                ChallengeCompletion.enrolment_id == enrolment_id,
                ChallengeCompletion.user_id == user.id,
                ChallengeCompletion.day_number == body.day,
            )
        )
    ).scalar_one_or_none()
    if existing is None:
        db.add(
            ChallengeCompletion(
                enrolment_id=enrolment_id,
                user_id=user.id,
                day_number=body.day,
                status="completed",
                linked_conversation_id=body.conversation_id,
                evidence_message_id=body.evidence_message_id,
            )
        )
    else:
        existing.status = "completed"
        existing.linked_conversation_id = body.conversation_id
        existing.evidence_message_id = body.evidence_message_id
    await db.commit()
    return await _build_challenge_out(db, enrolment, user.id)


@router.post("/{enrolment_id}/skip", response_model=ChallengeOut)
async def skip_day(
    enrolment_id: str,
    body: ChallengeSkipIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChallengeOut:
    enrolment = await db.get(ChallengeEnrolment, enrolment_id)
    if enrolment is None:
        raise NotFoundError("Challenge not found.")
    await require_circle_member(db, enrolment.circle_id, user.id)
    existing = (
        await db.execute(
            select(ChallengeCompletion).where(
                ChallengeCompletion.enrolment_id == enrolment_id,
                ChallengeCompletion.user_id == user.id,
                ChallengeCompletion.day_number == body.day,
            )
        )
    ).scalar_one_or_none()
    if existing is None:
        db.add(ChallengeCompletion(enrolment_id=enrolment_id, user_id=user.id, day_number=body.day, status="skipped"))
    else:
        existing.status = "skipped"
    await db.commit()
    return await _build_challenge_out(db, enrolment, user.id)


@router.patch("/{enrolment_id}", response_model=ChallengeOut)
async def patch_challenge(
    enrolment_id: str,
    body: ChallengePatchIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChallengeOut:
    enrolment = await db.get(ChallengeEnrolment, enrolment_id)
    if enrolment is None:
        raise NotFoundError("Challenge not found.")
    await require_circle_member(db, enrolment.circle_id, user.id)
    if enrolment.status != "completed":
        enrolment.status = "paused" if body.paused else "active"
    await db.commit()
    return await _build_challenge_out(db, enrolment, user.id)

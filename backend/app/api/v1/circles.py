from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.errors import ForbiddenError, NotFoundError
from app.db.base import utcnow
from app.db.session import get_db
from app.models.entities import (
    ChallengeEnrolment,
    CircleAdminSettings,
    FamilyCircle,
    FamilyMember,
    Profile,
)
from app.schemas.api import (
    CircleAdminSettingsOut,
    CircleAdminSettingsPatch,
    CircleCreateIn,
    CircleRenameIn,
    DailyPromptOut,
    FamilyCircleOut,
    FamilyMemberOut,
    MemberRolePatch,
)
from app.services.access import require_circle_admin, require_circle_member
from app.services.challenge_data import DAILY_PROMPTS

router = APIRouter(prefix="/circles", tags=["circles"])


async def _circle_member_count(db: AsyncSession, circle_id: str) -> int:
    res = await db.execute(
        select(func.count(FamilyMember.id)).where(
            FamilyMember.circle_id == circle_id,
            FamilyMember.status == "active",
        )
    )
    return int(res.scalar_one() or 0)


@router.get("", response_model=list[FamilyCircleOut])
async def list_circles(
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[FamilyCircleOut]:
    rows = (
        await db.execute(
            select(FamilyCircle, FamilyMember)
            .join(FamilyMember, FamilyMember.circle_id == FamilyCircle.id)
            .where(
                FamilyMember.user_id == user.id,
                FamilyMember.status == "active",
                FamilyCircle.archived_at.is_(None),
            )
            .order_by(FamilyCircle.created_at.desc())
        )
    ).all()
    out: list[FamilyCircleOut] = []
    for circle, member in rows:
        out.append(
            FamilyCircleOut(
                id=circle.id,
                name=circle.name,
                avatar_url=None,
                member_count=await _circle_member_count(db, circle.id),
                role=member.role,  # type: ignore[arg-type]
            )
        )
    return out


@router.post("", response_model=FamilyCircleOut, status_code=201)
async def create_circle(
    body: CircleCreateIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FamilyCircleOut:
    circle = FamilyCircle(name=body.name.strip(), created_by=user.id)
    db.add(circle)
    await db.flush()
    db.add(
        FamilyMember(
            circle_id=circle.id,
            user_id=user.id,
            role="owner",
            status="active",
            joined_at=utcnow(),
        )
    )
    db.add(CircleAdminSettings(circle_id=circle.id))
    db.add(ChallengeEnrolment(circle_id=circle.id))
    await db.commit()
    return FamilyCircleOut(id=circle.id, name=circle.name, avatar_url=None, member_count=1, role="owner")


@router.get("/{circle_id}", response_model=FamilyCircleOut)
async def get_circle(
    circle_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FamilyCircleOut:
    member = await require_circle_member(db, circle_id, user.id)
    circle = await db.get(FamilyCircle, circle_id)
    assert circle is not None
    return FamilyCircleOut(
        id=circle.id,
        name=circle.name,
        avatar_url=None,
        member_count=await _circle_member_count(db, circle.id),
        role=member.role,  # type: ignore[arg-type]
    )


@router.patch("/{circle_id}", response_model=FamilyCircleOut)
async def rename_circle(
    circle_id: str,
    body: CircleRenameIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FamilyCircleOut:
    member = await require_circle_admin(db, circle_id, user.id)
    circle = await db.get(FamilyCircle, circle_id)
    assert circle is not None
    circle.name = body.name.strip()
    await db.commit()
    return FamilyCircleOut(
        id=circle.id,
        name=circle.name,
        avatar_url=None,
        member_count=await _circle_member_count(db, circle.id),
        role=member.role,  # type: ignore[arg-type]
    )


@router.delete("/{circle_id}", status_code=204)
async def archive_circle(
    circle_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    member = await require_circle_admin(db, circle_id, user.id)
    if member.role != "owner":
        raise ForbiddenError("Only the circle owner can archive this circle.")
    circle = await db.get(FamilyCircle, circle_id)
    assert circle is not None
    circle.archived_at = utcnow()
    await db.commit()
    return Response(status_code=204)


@router.get("/{circle_id}/members", response_model=list[FamilyMemberOut])
async def list_members(
    circle_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[FamilyMemberOut]:
    await require_circle_member(db, circle_id, user.id)
    rows = (
        await db.execute(
            select(FamilyMember, Profile)
            .join(Profile, Profile.id == FamilyMember.user_id)
            .where(FamilyMember.circle_id == circle_id, FamilyMember.status == "active")
            .order_by(FamilyMember.joined_at.asc())
        )
    ).all()
    return [
        FamilyMemberOut(
            id=fm.user_id,
            display_name=prof.display_name or "Family member",
            avatar_url=None,
            relationship=fm.relationship,
            preferred_language=prof.preferred_spoken_language,
            role=fm.role,  # type: ignore[arg-type]
            last_active_at=fm.last_active_at.isoformat(),
            is_you=fm.user_id == user.id,
        )
        for fm, prof in rows
    ]


@router.patch("/{circle_id}/members/{member_id}", status_code=204)
async def update_member_role(
    circle_id: str,
    member_id: str,
    body: MemberRolePatch,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    await require_circle_admin(db, circle_id, user.id)
    res = await db.execute(
        select(FamilyMember).where(
            FamilyMember.circle_id == circle_id,
            (FamilyMember.user_id == member_id) | (FamilyMember.id == member_id),
            FamilyMember.status == "active",
        )
    )
    target = res.scalar_one_or_none()
    if target is None:
        raise NotFoundError("Member not found.")
    if target.role == "owner" and body.role != "owner":
        raise ForbiddenError("Cannot demote the circle owner.")
    target.role = body.role
    await db.commit()
    return Response(status_code=204)


@router.delete("/{circle_id}/members/{member_id}", status_code=204)
async def remove_member(
    circle_id: str,
    member_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    await require_circle_admin(db, circle_id, user.id)
    res = await db.execute(
        select(FamilyMember).where(
            FamilyMember.circle_id == circle_id,
            (FamilyMember.user_id == member_id) | (FamilyMember.id == member_id),
            FamilyMember.status == "active",
        )
    )
    target = res.scalar_one_or_none()
    if target is None:
        raise NotFoundError("Member not found.")
    if target.role == "owner":
        raise ForbiddenError("The circle owner cannot be removed.")
    target.status = "removed"
    await db.commit()
    return Response(status_code=204)


@router.get("/{circle_id}/settings", response_model=CircleAdminSettingsOut)
async def get_admin_settings(
    circle_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CircleAdminSettingsOut:
    await require_circle_member(db, circle_id, user.id)
    settings = await db.get(CircleAdminSettings, circle_id)
    if settings is None:
        settings = CircleAdminSettings(circle_id=circle_id)
        db.add(settings)
        await db.commit()
    return CircleAdminSettingsOut(
        challenge_enabled=settings.challenge_enabled,
        challenge_reminders=settings.challenge_reminders,
        invite_expiry_days=settings.invite_expiry_days,
    )


@router.patch("/{circle_id}/settings", response_model=CircleAdminSettingsOut)
async def update_admin_settings(
    circle_id: str,
    patch: CircleAdminSettingsPatch,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CircleAdminSettingsOut:
    await require_circle_admin(db, circle_id, user.id)
    settings = await db.get(CircleAdminSettings, circle_id)
    if settings is None:
        settings = CircleAdminSettings(circle_id=circle_id)
        db.add(settings)
    if patch.challenge_enabled is not None:
        settings.challenge_enabled = patch.challenge_enabled
    if patch.challenge_reminders is not None:
        settings.challenge_reminders = patch.challenge_reminders
    if patch.invite_expiry_days is not None:
        settings.invite_expiry_days = patch.invite_expiry_days
    await db.commit()
    return CircleAdminSettingsOut(
        challenge_enabled=settings.challenge_enabled,
        challenge_reminders=settings.challenge_reminders,
        invite_expiry_days=settings.invite_expiry_days,
    )


@router.get("/{circle_id}/prompt", response_model=DailyPromptOut)
async def get_daily_prompt(
    circle_id: str,
    index: int = Query(default=0),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DailyPromptOut:
    await require_circle_member(db, circle_id, user.id)
    idx = index % len(DAILY_PROMPTS)
    return DailyPromptOut(id=f"prompt-{idx}", question=DAILY_PROMPTS[idx])

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.errors import NotFoundError, ValidationAppError
from app.core.security import generate_invite_token, hash_invite_token
from app.db.base import utcnow
from app.db.session import get_db
from app.models.entities import CircleAdminSettings, FamilyCircle, FamilyInvite, FamilyMember, Profile
from app.schemas.api import FamilyCircleOut, InviteOut, InvitePreviewOut
from app.services.access import require_circle_admin

router = APIRouter(tags=["invites"])


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _invite_status(inv: FamilyInvite) -> str:
    if inv.revoked_at is not None:
        return "revoked"
    if _as_utc(inv.expires_at) <= utcnow() or inv.uses_count >= inv.max_uses:
        return "expired"
    return "active"


@router.get("/circles/{circle_id}/invites", response_model=list[InviteOut])
async def list_invites(
    circle_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[InviteOut]:
    await require_circle_admin(db, circle_id, user.id)
    rows = (
        await db.execute(
            select(FamilyInvite)
            .where(FamilyInvite.circle_id == circle_id)
            .order_by(FamilyInvite.created_at.desc())
        )
    ).scalars().all()
    return [
        InviteOut(
            id=inv.id,
            token=inv.token_hint,
            created_at=inv.created_at.isoformat(),
            expires_at=inv.expires_at.isoformat(),
            max_uses=inv.max_uses,
            uses=inv.uses_count,
            status=_invite_status(inv),  # type: ignore[arg-type]
        )
        for inv in rows
    ]


@router.post("/circles/{circle_id}/invites", response_model=InviteOut, status_code=201)
async def create_invite(
    circle_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> InviteOut:
    await require_circle_admin(db, circle_id, user.id)
    settings = await db.get(CircleAdminSettings, circle_id)
    days = settings.invite_expiry_days if settings else 7
    raw_token = generate_invite_token()
    inv = FamilyInvite(
        circle_id=circle_id,
        token_hash=hash_invite_token(raw_token),
        token_hint=f"…{raw_token[-6:]}",
        created_by=user.id,
        expires_at=utcnow() + timedelta(days=days),
        max_uses=5,
        uses_count=0,
    )
    db.add(inv)
    await db.commit()
    # Raw token is returned ONLY on creation; the DB keeps only its SHA-256 hash.
    return InviteOut(
        id=inv.id,
        token=raw_token,
        created_at=inv.created_at.isoformat(),
        expires_at=inv.expires_at.isoformat(),
        max_uses=inv.max_uses,
        uses=inv.uses_count,
        status="active",
    )


@router.delete("/circles/{circle_id}/invites/{invite_id}", status_code=204)
async def revoke_invite(
    circle_id: str,
    invite_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    await require_circle_admin(db, circle_id, user.id)
    inv = await db.get(FamilyInvite, invite_id)
    if inv is None or inv.circle_id != circle_id:
        raise NotFoundError("Invite not found.")
    inv.revoked_at = utcnow()
    await db.commit()
    return Response(status_code=204)


@router.get("/invites/{token}", response_model=InvitePreviewOut)
async def preview_invite(
    token: str,
    db: AsyncSession = Depends(get_db),
) -> InvitePreviewOut:
    inv = (
        await db.execute(select(FamilyInvite).where(FamilyInvite.token_hash == hash_invite_token(token)))
    ).scalar_one_or_none()
    if inv is None or _invite_status(inv) != "active":
        return InvitePreviewOut(circle_name="", invited_by="", member_names=[], valid=False)
    circle = await db.get(FamilyCircle, inv.circle_id)
    inviter = await db.get(Profile, inv.created_by)
    member_rows = (
        await db.execute(
            select(Profile.display_name)
            .join(FamilyMember, FamilyMember.user_id == Profile.id)
            .where(FamilyMember.circle_id == inv.circle_id, FamilyMember.status == "active")
        )
    ).scalars().all()
    return InvitePreviewOut(
        circle_name=circle.name if circle else "",
        invited_by=(inviter.display_name if inviter else "") or "A family member",
        member_names=[n or "Member" for n in member_rows],
        valid=circle is not None and circle.archived_at is None,
    )


@router.post("/invites/{token}/accept", response_model=FamilyCircleOut)
async def accept_invite(
    token: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FamilyCircleOut:
    stmt = select(FamilyInvite).where(FamilyInvite.token_hash == hash_invite_token(token))
    if db.bind is not None and db.bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update()
    inv = (await db.execute(stmt)).scalar_one_or_none()
    if inv is None or _invite_status(inv) != "active":
        raise ValidationAppError("Invite link is invalid, expired, or revoked.")

    circle = await db.get(FamilyCircle, inv.circle_id)
    if circle is None or circle.archived_at is not None:
        raise NotFoundError("Circle not found.")

    existing = (
        await db.execute(
            select(FamilyMember).where(
                FamilyMember.circle_id == inv.circle_id,
                FamilyMember.user_id == user.id,
            )
        )
    ).scalar_one_or_none()

    if existing is None or existing.status != "active":
        # Atomically claim one invite slot so simultaneous joins cannot exceed max_uses.
        claim = await db.execute(
            update(FamilyInvite)
            .where(
                FamilyInvite.id == inv.id,
                FamilyInvite.revoked_at.is_(None),
                FamilyInvite.uses_count < FamilyInvite.max_uses,
            )
            .values(uses_count=FamilyInvite.uses_count + 1)
        )
        if not claim.rowcount:
            await db.rollback()
            raise ValidationAppError("Invite link has reached its maximum number of uses.")

        if existing is None:
            db.add(
                FamilyMember(
                    circle_id=inv.circle_id,
                    user_id=user.id,
                    role="member",
                    status="active",
                    joined_at=utcnow(),
                )
            )
            role = "member"
        else:
            # Removed members (including former admins) always rejoin as ordinary members.
            existing.status = "active"
            existing.role = "member"
            existing.joined_at = utcnow()
            role = "member"
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            settled = (
                await db.execute(
                    select(FamilyMember).where(
                        FamilyMember.circle_id == inv.circle_id,
                        FamilyMember.user_id == user.id,
                    )
                )
            ).scalar_one_or_none()
            role = settled.role if settled else "member"
    else:
        role = existing.role

    count_res = await db.execute(
        select(func.count(FamilyMember.id)).where(
            FamilyMember.circle_id == circle.id,
            FamilyMember.status == "active",
        )
    )
    return FamilyCircleOut(
        id=circle.id,
        name=circle.name,
        avatar_url=None,
        member_count=int(count_res.scalar_one() or 0),
        role=role,  # type: ignore[arg-type]
    )

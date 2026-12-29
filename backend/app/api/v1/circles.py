import json
from datetime import timedelta

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import CreditExhaustedError, ForbiddenError, NotFoundError, ProviderError
from app.db.base import utcnow
from app.db.session import get_db
from app.models.entities import (
    CallRoom,
    ChallengeEnrolment,
    CircleAdminSettings,
    Conversation,
    DailyPrompt,
    FamilyCircle,
    FamilyInvite,
    FamilyMember,
    FamilyMemberCallSettings,
    Message,
    MessageTranscript,
    Profile,
)
from app.schemas.api import (
    CircleAdminSettingsOut,
    CircleAdminSettingsPatch,
    CircleCreateIn,
    CircleRenameIn,
    DailyPromptOut,
    FamilyCircleOut,
    FamilyMemberCallSettingsOut,
    FamilyMemberOut,
    FamilyMemberProfilePatch,
    MemberRolePatch,
)
from app.services.access import require_circle_admin, require_circle_member
from app.services.challenge_data import DAILY_PROMPTS
from app.services.livekit import remove_participant_from_room
from app.services.sarvam.chat import ChatModelProvider, strip_json_fence
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.sarvam.decisions import DecisionService
from app.services.sarvam.managed_agents import ManagedAgentsService
from app.services.sarvam.voice_agents import mask_phone_e164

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
            select(FamilyMember, Profile, FamilyMemberCallSettings)
            .join(Profile, Profile.id == FamilyMember.user_id)
            .outerjoin(FamilyMemberCallSettings, FamilyMemberCallSettings.family_member_id == FamilyMember.id)
            .where(FamilyMember.circle_id == circle_id, FamilyMember.status == "active")
            .order_by(FamilyMember.joined_at.asc())
        )
    ).all()
    return [
        FamilyMemberOut(
            id=fm.user_id,
            member_record_id=fm.id,
            display_name=prof.display_name or "Family member",
            avatar_url=None,
            relationship=fm.relationship,
            generation_label=fm.generation_label,
            preferred_language=prof.preferred_spoken_language,
            role=fm.role,  # type: ignore[arg-type]
            last_active_at=fm.last_active_at.isoformat(),
            is_you=fm.user_id == user.id,
            call_settings=FamilyMemberCallSettingsOut(
                has_phone=bool(mcs and mcs.phone_e164),
                phone_masked=mask_phone_e164(mcs.phone_e164) if mcs else None,
                phone_verified=bool(mcs.phone_verified) if mcs else False,
                timezone=mcs.timezone if mcs else "Asia/Kolkata",
                calling_hours_start=mcs.calling_hours_start if mcs else "09:00",
                calling_hours_end=mcs.calling_hours_end if mcs else "20:00",
                do_not_call=bool(mcs.do_not_call) if mcs else False,
                allow_transcript_retention=bool(mcs.allow_transcript_retention) if mcs else False,
                allow_recording=bool(mcs.allow_recording) if mcs else False,
            ),
        )
        for fm, prof, mcs in rows
    ]


@router.patch("/{circle_id}/members/{member_id}", status_code=204)
async def update_member_role(
    circle_id: str,
    member_id: str,
    body: MemberRolePatch,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    actor = await require_circle_admin(db, circle_id, user.id)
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
    if body.role == "owner" and actor.role != "owner":
        raise ForbiddenError("Only a circle owner can grant the owner role.")
    if target.role == "owner" and actor.role != "owner":
        raise ForbiddenError("Only a circle owner can change an owner's role.")
    if target.role == "owner" and body.role != "owner":
        owner_count = int(
            (
                await db.execute(
                    select(func.count(FamilyMember.id)).where(
                        FamilyMember.circle_id == circle_id,
                        FamilyMember.status == "active",
                        FamilyMember.role == "owner",
                    )
                )
            ).scalar_one()
            or 0
        )
        if owner_count <= 1:
            raise ForbiddenError("Cannot demote the last circle owner.")
    target.role = body.role
    await db.commit()
    return Response(status_code=204)


@router.patch("/{circle_id}/members/{member_id}/profile", status_code=204)
async def update_member_profile_meta(
    circle_id: str,
    member_id: str,
    body: FamilyMemberProfilePatch,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    actor = await require_circle_member(db, circle_id, user.id)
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
    if target.user_id != user.id and actor.role not in ("owner", "admin"):
        raise ForbiddenError("Only this member or a circle admin can update relationship or generation label.")
    if "relationship" in body.model_fields_set:
        target.relationship = body.relationship.strip() if body.relationship and body.relationship.strip() else None
    if "generation_label" in body.model_fields_set:
        target.generation_label = body.generation_label
    await db.commit()
    return Response(status_code=204)


@router.delete("/{circle_id}/members/{member_id}", status_code=204)
async def remove_member(
    circle_id: str,
    member_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    actor = await require_circle_member(db, circle_id, user.id)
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
    is_self_leave = target.user_id == user.id
    if not is_self_leave and actor.role not in ("owner", "admin"):
        raise ForbiddenError("Only circle admins can remove another member.")
    if target.role == "owner":
        if not is_self_leave and actor.role != "owner":
            raise ForbiddenError("Only a circle owner can remove another owner.")
        owner_count = int(
            (
                await db.execute(
                    select(func.count(FamilyMember.id)).where(
                        FamilyMember.circle_id == circle_id,
                        FamilyMember.status == "active",
                        FamilyMember.role == "owner",
                    )
                )
            ).scalar_one()
            or 0
        )
        if owner_count <= 1:
            raise ForbiddenError("The last circle owner cannot leave or be removed.")
    target.status = "removed"
    if target.role == "admin":
        target.role = "member"
    # Revoke active invites created by the removed/departed member.
    invites = (
        await db.execute(
            select(FamilyInvite).where(
                FamilyInvite.circle_id == circle_id,
                FamilyInvite.created_by == target.user_id,
                FamilyInvite.revoked_at.is_(None),
            )
        )
    ).scalars().all()
    now = utcnow()
    for inv in invites:
        inv.revoked_at = now
    # Disconnect removed member from any active/ringing LiveKit rooms in this circle.
    live_rooms = (
        await db.execute(
            select(CallRoom.livekit_room_name).where(
                CallRoom.circle_id == circle_id,
                CallRoom.status.in_(("ringing", "active")),
            )
        )
    ).scalars().all()
    await db.commit()
    for room_name in live_rooms:
        await remove_participant_from_room(room_name=room_name, identity=target.user_id)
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


def get_prompt_chat_provider() -> ChatModelProvider:
    return ChatModelProvider()


def get_prompt_decision_service() -> DecisionService:
    return DecisionService()


@router.post("/{circle_id}/prompt/generate")
async def generate_daily_prompt(
    circle_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    chat: ChatModelProvider = Depends(get_prompt_chat_provider),
    decisions: DecisionService = Depends(get_prompt_decision_service),
) -> dict[str, object]:
    """Draft 3 warm conversation starters and use Sarvam Prism to choose the best candidate."""
    await require_circle_member(db, circle_id, user.id)
    prof = await db.get(Profile, user.id)
    lang = prof.preferred_spoken_language if prof else "en-IN"
    await check_credit_reserve(db, settings)

    draft = await chat.generate(
        model_id="sarvam-105b-conversations",
        messages=[
            {
                "role": "system",
                "content": (
                    "Write 3 warm, simple family conversation questions suitable for all ages. "
                    "Never infer emotions, health, or conflict. "
                    'Return ONLY JSON: {"prompts": ["...", "...", "..."]}.'
                ),
            },
            {"role": "user", "content": f"Language preference: {lang}. Keep each under 20 words."},
        ],
        max_tokens=220,
    )
    candidates: list[str] = []
    try:
        parsed = json.loads(strip_json_fence(draft.text))
        raw_list = parsed.get("prompts")
        if isinstance(raw_list, list):
            candidates = [str(p).strip() for p in raw_list if str(p).strip()][:3]
    except json.JSONDecodeError:
        candidates = [line.strip("- •\t ") for line in draft.text.splitlines() if line.strip()][:3]
    if not candidates:
        candidates = [DAILY_PROMPTS[0]]

    chosen = candidates[0]
    selected_by = "sarvam-105b-conversations"
    if len(candidates) > 1:
        try:
            rank = await decisions.score_choices(
                text=" | ".join(candidates),
                choices=candidates,
                criteria="Select the warmest, simplest, most inclusive question for a multilingual family voice note.",
                model_id=settings.default_decision_model,
            )
            if rank.label in candidates:
                chosen = rank.label
                selected_by = rank.model_id
            await record_job_run(
                db,
                job_type="prompt_rank",
                model_id=rank.model_id,
                status="ok",
                user_id=user.id,
                circle_id=circle_id,
                latency_ms=rank.latency_ms,
                estimated_credits=0.1,
            )
        except (ProviderError, CreditExhaustedError):
            # Prism ranking is optional assistance; fall back cleanly to first draft.
            pass

    prompt_row = DailyPrompt(
        circle_id=circle_id,
        prompt_text=chosen,
        language_code=lang,
        theme="warmth",
        created_by_model=selected_by,
    )
    db.add(prompt_row)
    await record_job_run(
        db,
        job_type="prompt_generate",
        model_id=draft.model_id,
        status="ok",
        user_id=user.id,
        circle_id=circle_id,
        input_tokens=draft.input_tokens,
        output_tokens=draft.output_tokens,
        latency_ms=draft.latency_ms,
        estimated_credits=0.25,
    )
    await db.commit()
    await db.refresh(prompt_row)
    return {
        "id": prompt_row.id,
        "question": prompt_row.prompt_text,
        "selectedBy": selected_by,
        "candidatesConsidered": len(candidates),
        "aiGenerated": True,
    }


@router.get("/{circle_id}/recap")
async def get_weekly_recap(
    circle_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    chat: ChatModelProvider = Depends(get_prompt_chat_provider),
) -> dict[str, object]:
    """Opt-in weekly family summary covering only messages visible to this circle member."""
    await require_circle_member(db, circle_id, user.id)
    since = utcnow() - timedelta(days=7)
    rows = (
        await db.execute(
            select(Message, Profile.display_name)
            .join(Conversation, Conversation.id == Message.conversation_id)
            .join(Profile, Profile.id == Message.sender_id)
            .where(
                Conversation.circle_id == circle_id,
                Message.deleted_at.is_(None),
                Message.created_at >= since,
            )
            .order_by(Message.created_at.asc())
            .limit(40)
        )
    ).all()

    if not rows:
        return {
            "circleId": circle_id,
            "messageCount": 0,
            "summary": "No messages shared in the past 7 days yet.",
            "aiGenerated": False,
            "modelId": None,
        }

    snippets: list[str] = []
    for msg, sender_name in rows:
        body = msg.text_body or ""
        if msg.message_type == "voice" and not body:
            tr = (
                await db.execute(
                    select(MessageTranscript.transcript_text)
                    .where(MessageTranscript.message_id == msg.id)
                    .order_by(MessageTranscript.created_at.desc())
                    .limit(1)
                )
            ).scalar_one_or_none()
            body = tr or "(voice note)"
        if body:
            snippets.append(f"{sender_name}: {body[:160]}")

    if not snippets:
        return {
            "circleId": circle_id,
            "messageCount": len(rows),
            "summary": f"{len(rows)} family moments were shared this week (no text transcripts yet).",
            "aiGenerated": False,
            "modelId": None,
        }

    await check_credit_reserve(db, settings)
    res = await chat.generate(
        model_id="sarvam-105b-conversations",
        messages=[
            {
                "role": "system",
                "content": (
                    "Summarize these family updates in 2-3 warm, factual bullet points. "
                    "Do not infer emotions, health, or relationships."
                ),
            },
            {"role": "user", "content": "\n".join(snippets)[:2400]},
        ],
        max_tokens=260,
    )
    await record_job_run(
        db,
        job_type="weekly_recap",
        model_id=res.model_id,
        status="ok",
        user_id=user.id,
        circle_id=circle_id,
        input_tokens=res.input_tokens,
        output_tokens=res.output_tokens,
        latency_ms=res.latency_ms,
        estimated_credits=0.35,
    )
    await db.commit()
    return {
        "circleId": circle_id,
        "messageCount": len(rows),
        "summary": res.text,
        "aiGenerated": True,
        "modelId": res.model_id,
    }


@router.post("/{circle_id}/recap/managed-draft")
async def create_managed_recap_draft(
    circle_id: str,
    theme: str = Query(default="weekly catch-up", max_length=80),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    await require_circle_admin(db, circle_id, user.id)
    return await ManagedAgentsService().draft_weekly_recap(circle_id=circle_id, theme=theme)

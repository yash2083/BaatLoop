"""In-app WebRTC Family Calling (LiveKit SFU — NOT PSTN/telephony) + AI Call Companion."""

import json
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import AppError, ForbiddenError, NotFoundError, ProviderError, ValidationAppError
from app.db.base import new_id, utcnow
from app.db.session import get_db
from app.models.entities import (
    CallEvent,
    CallParticipant,
    CallRoom,
    FamilyMember,
    FamilyMemory,
    FamilyQuest,
    MemorySource,
    Profile,
)
from app.schemas.api import CamelModel
from app.services.access import require_circle_member
from app.services.connection_score import record_connection_event
from app.services.livekit import get_livekit_capabilities, mint_room_token
from app.services.memory.rag import hybrid_search
from app.services.sarvam.chat import ChatModelProvider, strip_json_fence
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.sarvam.embeddings import EmbeddingService

router = APIRouter(prefix="/calls", tags=["webrtc-calls"])


def get_calls_llm() -> ChatModelProvider:
    return ChatModelProvider()


def get_calls_embedder() -> EmbeddingService:
    return EmbeddingService()


class CreateCallRoomIn(CamelModel):
    circle_id: str = Field(min_length=1, max_length=128)
    title: str | None = Field(default=None, max_length=180)
    call_type: Literal["audio", "video", "group"] = "audio"
    participant_user_ids: list[str] = Field(default_factory=list)
    conversation_id: str | None = None
    scheduled_for: str | None = None


class CallRespondIn(CamelModel):
    action: Literal["accept", "decline", "join", "leave", "end", "cancel", "mark_missed"]
    recording_consent: bool | None = None


class CompanionIn(CamelModel):
    phase: Literal["before", "during", "after"] = "before"
    topic_hint: str | None = Field(default=None, max_length=240)


class PostCallNoteIn(CamelModel):
    note: str = Field(min_length=2, max_length=3000)
    propose_memory: bool = True
    memory_title: str | None = Field(default=None, max_length=200)


async def _serialize_room(db: AsyncSession, room: CallRoom) -> dict[str, object]:
    p_rows = (
        await db.execute(
            select(CallParticipant, Profile)
            .join(Profile, Profile.id == CallParticipant.user_id)
            .where(CallParticipant.room_id == room.id)
        )
    ).all()
    participants = [
        {
            "userId": cp.user_id,
            "displayName": prof.display_name or "Family member",
            "inviteStatus": cp.invite_status,
            "joinedAt": cp.joined_at.isoformat() if cp.joined_at else None,
            "leftAt": cp.left_at.isoformat() if cp.left_at else None,
        }
        for cp, prof in p_rows
    ]
    return {
        "id": room.id,
        "circleId": room.circle_id,
        "createdBy": room.created_by,
        "conversationId": room.conversation_id,
        "title": room.title,
        "callType": room.call_type,
        "livekitRoomName": room.livekit_room_name,
        "status": room.status,
        "scheduledFor": room.scheduled_for.isoformat() if room.scheduled_for else None,
        "startedAt": room.started_at.isoformat() if room.started_at else None,
        "endedAt": room.ended_at.isoformat() if room.ended_at else None,
        "durationSeconds": room.duration_seconds,
        "recordingConsentAll": room.recording_consent_all,
        "aiCompanionNotes": room.ai_companion_notes,
        "participants": participants,
        "createdAt": room.created_at.isoformat(),
    }


@router.get("/capabilities")
async def call_capabilities(
    _user: AuthUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    caps = get_livekit_capabilities(settings)
    return {
        "provider": "livekit",
        "configured": caps.configured,
        "livekitUrl": caps.url,
        "missingEnvVars": caps.missing,
        "message": (
            "LiveKit WebRTC SFU ready for 1:1 and group audio/video family calls."
            if caps.configured
            else "LiveKit media credentials are not configured yet. Add LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET to backend/.env to enable live audio/video streams. Room scheduling, call history, and AI Call Companion are active."
        ),
    }


@router.get("/rooms")
async def list_rooms(
    circle_id: str = Query(alias="circleId"),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, object]]:
    await require_circle_member(db, circle_id, user.id)
    rows = (
        await db.execute(
            select(CallRoom)
            .where(CallRoom.circle_id == circle_id)
            .order_by(CallRoom.created_at.desc())
            .limit(40)
        )
    ).scalars().all()
    out: list[dict[str, object]] = []
    for r in rows:
        data = await _serialize_room(db, r)
        participants = data.get("participants", [])
        is_invited = any(isinstance(p, dict) and p.get("userId") == user.id for p in participants)
        # Keep 1:1 calls private to creator & invited participants; circle members may see group calls.
        if r.call_type == "group" or r.created_by == user.id or is_invited:
            out.append(data)
    return out


@router.post("/rooms", status_code=201)
async def create_room(
    body: CreateCallRoomIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    await require_circle_member(db, body.circle_id, user.id)

    active_ids = set(
        (
            await db.execute(
                select(FamilyMember.user_id).where(
                    FamilyMember.circle_id == body.circle_id, FamilyMember.status == "active"
                )
            )
        )
        .scalars()
        .all()
    )
    invitees = [uid for uid in dict.fromkeys(body.participant_user_ids) if uid in active_ids and uid != user.id]
    if not body.scheduled_for and body.participant_user_ids and not invitees:
        raise ValidationAppError("Selected participants must be active members of this family circle.")

    scheduled_dt: datetime | None = None
    status = "ringing"
    if body.scheduled_for:
        try:
            scheduled_dt = datetime.fromisoformat(body.scheduled_for.replace("Z", "+00:00"))
            if scheduled_dt.tzinfo is None:
                scheduled_dt = scheduled_dt.replace(tzinfo=timezone.utc)
        except ValueError as exc:
            raise ValidationAppError("scheduledFor must be an ISO-8601 timestamp.") from exc
        status = "scheduled"

    # Guard against duplicate active ringing call by the same creator in the same circle.
    if status == "ringing":
        dup = (
            await db.execute(
                select(CallRoom).where(
                    CallRoom.circle_id == body.circle_id,
                    CallRoom.created_by == user.id,
                    CallRoom.status == "ringing",
                )
            )
        ).scalars().first()
        if dup is not None:
            return await _serialize_room(db, dup)

    room = CallRoom(
        circle_id=body.circle_id,
        created_by=user.id,
        conversation_id=body.conversation_id,
        title=(body.title or ("Group family call" if body.call_type == "group" else "Family call")).strip()[:180],
        call_type=body.call_type,
        livekit_room_name=f"baatloop-{body.circle_id[:8]}-{new_id()[:12]}",
        status=status,
        scheduled_for=scheduled_dt,
    )
    db.add(room)
    await db.flush()

    db.add(CallParticipant(room_id=room.id, user_id=user.id, invite_status="accepted" if status == "ringing" else "invited"))
    for uid in invitees:
        db.add(CallParticipant(room_id=room.id, user_id=uid, invite_status="ringing" if status == "ringing" else "invited"))
    db.add(CallEvent(room_id=room.id, actor_id=user.id, event_type=f"room_{status}", payload_json={"callType": body.call_type}))
    await db.commit()
    await db.refresh(room)
    return await _serialize_room(db, room)


@router.get("/rooms/{room_id}")
async def get_room(
    room_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    room = await db.get(CallRoom, room_id)
    if room is None:
        raise NotFoundError("Call room not found.")
    await require_circle_member(db, room.circle_id, user.id)
    return await _serialize_room(db, room)


@router.post("/rooms/{room_id}/token")
async def get_room_token(
    room_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    """Mint a short-lived LiveKit room JWT strictly for authorised circle/room participants."""
    room = await db.get(CallRoom, room_id)
    if room is None:
        raise NotFoundError("Call room not found.")
    await require_circle_member(db, room.circle_id, user.id)

    part = (
        await db.execute(
            select(CallParticipant).where(CallParticipant.room_id == room.id, CallParticipant.user_id == user.id)
        )
    ).scalar_one_or_none()
    if part is None and room.created_by != user.id:
        if room.call_type == "group":
            db.add(CallParticipant(room_id=room.id, user_id=user.id, invite_status="joined"))
            await db.commit()
        else:
            raise ForbiddenError("You are not invited to this family call.")

    caps = get_livekit_capabilities(settings)
    if not caps.configured:
        raise AppError(
            503,
            "livekit_not_configured",
            "LiveKit SFU is not configured on this server. Set LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET in backend/.env to connect live audio/video.",
        )

    prof = await db.get(Profile, user.id)
    token, url, exp = mint_room_token(
        room_name=room.livekit_room_name,
        identity=user.id,
        display_name=(prof.display_name if prof else user.display_name) or "Family member",
        settings=settings,
    )
    return {"token": token, "url": url, "roomName": room.livekit_room_name, "expiresAt": exp}


@router.post("/rooms/{room_id}/respond")
async def respond_to_room(
    room_id: str,
    body: CallRespondIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    room = await db.get(CallRoom, room_id)
    if room is None:
        raise NotFoundError("Call room not found.")
    await require_circle_member(db, room.circle_id, user.id)

    part = (
        await db.execute(
            select(CallParticipant).where(CallParticipant.room_id == room.id, CallParticipant.user_id == user.id)
        )
    ).scalar_one_or_none()
    if part is None:
        if room.call_type == "group" or room.created_by == user.id:
            part = CallParticipant(room_id=room.id, user_id=user.id, invite_status="invited")
            db.add(part)
            await db.flush()
        else:
            raise ForbiddenError("You are not invited to this call.")

    now = utcnow()
    if body.recording_consent is not None:
        # Never enable recording automatically — require explicit opt-in.
        room.recording_consent_all = bool(body.recording_consent)

    if body.action in ("accept", "join"):
        part.invite_status = "joined" if body.action == "join" else "accepted"
        part.joined_at = part.joined_at or now
        if room.status in ("ringing", "scheduled"):
            room.status = "active"
            room.started_at = room.started_at or now
    elif body.action == "decline":
        part.invite_status = "declined"
        if room.call_type != "group":
            room.status = "declined"
            room.ended_at = now
    elif body.action == "leave":
        part.invite_status = "left"
        part.left_at = now
    elif body.action == "cancel":
        if room.created_by != user.id:
            raise ForbiddenError("Only the host can cancel a scheduled or ringing call.")
        room.status = "cancelled"
        room.ended_at = now
    elif body.action == "mark_missed":
        room.status = "missed"
        room.ended_at = now
        part.invite_status = "missed"
    elif body.action == "end":
        room.status = "ended"
        room.ended_at = now
        if room.started_at:
            st = room.started_at if room.started_at.tzinfo else room.started_at.replace(tzinfo=timezone.utc)
            room.duration_seconds = max(0, int((now - st).total_seconds()))
        part.left_at = now
        await record_connection_event(
            db,
            circle_id=room.circle_id,
            user_id=user.id,
            event_type="call_completed",
            ref_id=room.id,
            verification="verified",
        )

    db.add(CallEvent(room_id=room.id, actor_id=user.id, event_type=body.action))
    room.updated_at = now
    await db.commit()
    await db.refresh(room)
    return await _serialize_room(db, room)


@router.post("/rooms/{room_id}/companion")
async def call_companion(
    room_id: str,
    body: CompanionIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    llm: ChatModelProvider = Depends(get_calls_llm),
    embedder: EmbeddingService = Depends(get_calls_embedder),
) -> dict[str, object]:
    """Optional non-listening AI Call Companion grounded in approved memories & active quests."""
    room = await db.get(CallRoom, room_id)
    if room is None:
        raise NotFoundError("Call room not found.")
    member = await require_circle_member(db, room.circle_id, user.id)

    q = body.topic_hint or room.title or "family stories recipes traditions"
    hits = await hybrid_search(
        db,
        circle_id=room.circle_id,
        user_id=user.id,
        is_admin=member.role in ("owner", "admin"),
        query=q,
        top_k=4,
        include_documents=False,
        embedder=embedder,
        settings=settings,
    )
    active_quests = (
        await db.execute(
            select(FamilyQuest.title).where(FamilyQuest.circle_id == room.circle_id, FamilyQuest.status == "active").limit(3)
        )
    ).scalars().all()

    mem_block = "\n".join(f"- {h.title}: {h.chunk_text[:180]}" for h in hits) or "(No saved memories matched yet.)"
    quest_block = "\n".join(f"- {t}" for t in active_quests) or "(No active quests.)"

    await check_credit_reserve(db, settings)
    res = await llm.generate(
        model_id=settings.interactive_chat_model,
        messages=[
            {
                "role": "system",
                "content": (
                    f"Generate 3 warm, brief conversation prompts for the '{body.phase}' phase of a family call. "
                    "STRICT GROUNDING: Reference only facts explicitly present in <memories>. Never invent family stories or pretend to have listened to the call. "
                    'Return ONLY JSON: {"starters": ["...", "...", "..."], "followUpIdeas": ["...", "..."]}.'
                ),
            },
            {
                "role": "user",
                "content": f"<memories>\n{mem_block}\n</memories>\nActive quests:\n{quest_block}",
            },
        ],
        max_tokens=300,
    )
    starters = ["How has your week been going?", "What is a small happy moment from the last few days?", "Is there a family story you'd love us to remember?"]
    follow_ups = ["Want to save one story from this call to Family Memories?"]
    try:
        parsed = json.loads(strip_json_fence(res.text))
        if isinstance(parsed.get("starters"), list) and parsed["starters"]:
            starters = [str(x).strip() for x in parsed["starters"] if str(x).strip()][:4]
        if isinstance(parsed.get("followUpIdeas"), list) and parsed["followUpIdeas"]:
            follow_ups = [str(x).strip() for x in parsed["followUpIdeas"] if str(x).strip()][:3]
    except (json.JSONDecodeError, ProviderError):
        pass

    await record_job_run(
        db,
        job_type="call_companion",
        model_id=res.model_id,
        status="ok",
        user_id=user.id,
        circle_id=room.circle_id,
        input_tokens=res.input_tokens,
        output_tokens=res.output_tokens,
        latency_ms=res.latency_ms,
        estimated_credits=0.3,
    )
    await db.commit()
    return {
        "phase": body.phase,
        "starters": starters,
        "followUpIdeas": follow_ups,
        "relatedMemories": [
            {"id": h.memory_id, "title": h.title, "snippet": h.chunk_text[:160], "contributorName": h.contributor_name}
            for h in hits
            if h.memory_id
        ],
        "activeQuests": list(active_quests),
        "audioMonitored": False,
    }


@router.post("/rooms/{room_id}/post-call-note", status_code=201)
async def save_post_call_note(
    room_id: str,
    body: PostCallNoteIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Save an optional post-call note and optionally propose a PENDING family memory (never auto-approved)."""
    room = await db.get(CallRoom, room_id)
    if room is None:
        raise NotFoundError("Call room not found.")
    await require_circle_member(db, room.circle_id, user.id)

    room.ai_companion_notes = body.note.strip()
    proposed_memory_id: str | None = None
    if body.propose_memory:
        title = (body.memory_title or f"Notes from {room.title}").strip()[:200]
        src = MemorySource(
            circle_id=room.circle_id,
            source_type="conversation",
            source_ref_id=room.id,
            contributor_id=user.id,
            title=title,
            original_text=body.note.strip(),
            visibility="circle",
            processing_status="ready",
        )
        db.add(src)
        await db.flush()
        mem = FamilyMemory(
            circle_id=room.circle_id,
            source_id=src.id,
            title=title,
            content=body.note.strip(),
            memory_type="episodic",
            category="event",
            contributor_id=user.id,
            visibility="circle",
            approval_status="pending",
            confidence=0.9,
        )
        db.add(mem)
        await db.flush()
        proposed_memory_id = mem.id

    await db.commit()
    return {"roomId": room.id, "noteSaved": True, "proposedMemoryId": proposed_memory_id}

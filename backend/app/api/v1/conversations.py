import json

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import CreditExhaustedError, NotFoundError, ProviderError, ValidationAppError
from app.db.base import utcnow
from app.db.session import get_db
from app.models.entities import (
    Conversation,
    ConversationMember,
    FamilyMember,
    Message,
    MessageTranscript,
    Profile,
)
from app.schemas.api import (
    AddParticipantIn,
    ConversationCreateIn,
    ConversationOut,
    FollowUpSuggestionOut,
    LastMessageOut,
    PassSuggestionOut,
)
from app.services.access import require_circle_member, require_conversation_member
from app.services.sarvam.chat import ChatModelProvider, strip_json_fence
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.sarvam.decisions import DecisionService

router = APIRouter(tags=["conversations"])


def get_relay_chat() -> ChatModelProvider:
    return ChatModelProvider()


def get_relay_decisions() -> DecisionService:
    return DecisionService()


async def _serialize_conversation(db: AsyncSession, conv: Conversation, viewer_id: str) -> ConversationOut:
    # Include both explicit conversation_members and active circle members if none explicitly added.
    cm_ids = list(
        (
            await db.execute(
                select(ConversationMember.user_id).where(ConversationMember.conversation_id == conv.id)
            )
        )
        .scalars()
        .all()
    )
    active_circle_rows = (
        await db.execute(
            select(FamilyMember, Profile)
            .join(Profile, Profile.id == FamilyMember.user_id)
            .where(FamilyMember.circle_id == conv.circle_id, FamilyMember.status == "active")
        )
    ).all()
    active_ids = [fm.user_id for fm, _ in active_circle_rows]
    # Keep visibility consistent with existing circle conversations while surfacing participant list cleanly.
    member_ids = list(dict.fromkeys([*cm_ids, *active_ids])) if not cm_ids else list(dict.fromkeys(cm_ids))
    # For single-member circles or general threads where creator didn't invite explicitly, show active circle members.
    if len(member_ids) == 1 and len(active_ids) > 1 and conv.conversation_type == "general":
        member_ids = active_ids

    lang_set = sorted(
        {
            prof.preferred_spoken_language
            for fm, prof in active_circle_rows
            if fm.user_id in member_ids and prof.preferred_spoken_language
        }
    )

    # Keep unanswered state across system messages (e.g. "Conversation passed to ...")
    last_user_msg = (
        await db.execute(
            select(Message, Profile)
            .join(Profile, Profile.id == Message.sender_id)
            .where(
                Message.conversation_id == conv.id,
                Message.deleted_at.is_(None),
                Message.message_type != "system",
            )
            .order_by(Message.created_at.desc())
            .limit(1)
        )
    ).first()
    last_out: LastMessageOut | None = None
    unanswered = False
    if last_user_msg is not None:
        m, prof = last_user_msg
        snippet = (
            f"Voice message · {m.duration_sec or 0}s"
            if m.message_type == "voice"
            else (m.text_body or "")[:120]
        )
        last_out = LastMessageOut(
            sender_name=prof.display_name or "Member",
            snippet=snippet,
            type="voice" if m.message_type == "voice" else "text",
            created_at=m.created_at.isoformat(),
        )
        unanswered = m.sender_id != viewer_id

    return ConversationOut(
        id=conv.id,
        circle_id=conv.circle_id,
        title=conv.title,
        conversation_type=conv.conversation_type or "general",
        status=conv.status or "active",
        linked_quest_id=conv.linked_quest_id,
        linked_activity_id=conv.linked_activity_id,
        member_ids=member_ids,
        languages=lang_set,
        last_message=last_out,
        unread_count=1 if unanswered else 0,
        unanswered=unanswered,
    )


async def _recent_thread_context(db: AsyncSession, conversation_id: str, limit: int = 10) -> tuple[list[str], str]:
    rows = (
        await db.execute(
            select(Message, Profile.display_name)
            .join(Profile, Profile.id == Message.sender_id)
            .where(Message.conversation_id == conversation_id, Message.deleted_at.is_(None))
            .order_by(Message.created_at.desc())
            .limit(limit)
        )
    ).all()
    lines: list[str] = []
    for m, name in reversed(rows):
        if m.message_type == "system":
            continue
        text = m.text_body or ""
        if m.message_type == "voice" and not text:
            tr = (
                await db.execute(
                    select(MessageTranscript.transcript_text)
                    .where(MessageTranscript.message_id == m.id)
                    .order_by(MessageTranscript.created_at.desc())
                    .limit(1)
                )
            ).scalar_one_or_none()
            text = tr or "(voice note)"
        if text.strip():
            lines.append(f"{name or 'Member'}: {text.strip()[:220]}")
    return lines, "\n".join(lines)[:2000]


@router.get("/circles/{circle_id}/conversations", response_model=list[ConversationOut])
async def list_conversations(
    circle_id: str,
    filter_by: str | None = Query(default=None, alias="filter"),
    q: str | None = Query(default=None, max_length=200),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ConversationOut]:
    await require_circle_member(db, circle_id, user.id)
    rows = (
        await db.execute(
            select(Conversation)
            .where(Conversation.circle_id == circle_id)
            .order_by(Conversation.updated_at.desc())
        )
    ).scalars().all()
    grandparent_ids = set(
        (
            await db.execute(
                select(FamilyMember.user_id).where(
                    FamilyMember.circle_id == circle_id,
                    FamilyMember.status == "active",
                    (FamilyMember.generation_label == "grandparent")
                    | (FamilyMember.relationship.ilike("%grand%")),
                )
            )
        )
        .scalars()
        .all()
    )
    needle = (q or "").strip().lower()

    out: list[ConversationOut] = []
    for c in rows:
        item = await _serialize_conversation(db, c, user.id)
        if filter_by == "unanswered" and not item.unanswered:
            continue
        if filter_by == "mine" and user.id not in item.member_ids:
            continue
        if filter_by == "grandparents" and not (set(item.member_ids) & grandparent_ids):
            continue
        if filter_by in ("voice", "text"):
            has_type = (
                await db.execute(
                    select(Message.id)
                    .where(
                        Message.conversation_id == c.id,
                        Message.deleted_at.is_(None),
                        Message.message_type == filter_by,
                    )
                    .limit(1)
                )
            ).scalar_one_or_none()
            if has_type is None:
                continue
        if needle:
            title_hit = needle in item.title.lower()
            last_hit = item.last_message is not None and (
                needle in item.last_message.snippet.lower() or needle in item.last_message.sender_name.lower()
            )
            if not title_hit and not last_hit:
                msg_hit = (
                    await db.execute(
                        select(Message.id)
                        .where(
                            Message.conversation_id == c.id,
                            Message.deleted_at.is_(None),
                            Message.text_body.ilike(f"%{needle}%"),
                        )
                        .limit(1)
                    )
                ).scalar_one_or_none()
                if msg_hit is None:
                    continue
        out.append(item)
    return out


@router.post("/circles/{circle_id}/conversations", response_model=ConversationOut, status_code=201)
async def create_conversation(
    circle_id: str,
    body: ConversationCreateIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConversationOut:
    await require_circle_member(db, circle_id, user.id)
    conv = Conversation(
        circle_id=circle_id,
        title=body.title.strip(),
        conversation_type=body.conversation_type,
        created_by=user.id,
    )
    db.add(conv)
    await db.flush()
    db.add(ConversationMember(conversation_id=conv.id, user_id=user.id))
    if body.initial_prompt and body.initial_prompt.strip():
        db.add(
            Message(
                conversation_id=conv.id,
                sender_id=user.id,
                message_type="system",
                text_body=body.initial_prompt.strip(),
                processing_status="ready",
            )
        )
    await db.commit()
    return await _serialize_conversation(db, conv, user.id)


@router.get("/conversations/{conversation_id}", response_model=ConversationOut)
async def get_conversation(
    conversation_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConversationOut:
    conv, _ = await require_conversation_member(db, conversation_id, user.id)
    return await _serialize_conversation(db, conv, user.id)


@router.post("/conversations/{conversation_id}/follow-ups", response_model=FollowUpSuggestionOut)
async def suggest_follow_up_questions(
    conversation_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    chat: ChatModelProvider = Depends(get_relay_chat),
    decisions: DecisionService = Depends(get_relay_decisions),
) -> FollowUpSuggestionOut:
    """Use Sarvam 105B + Prism to generate non-repetitive, context-aware follow-up questions."""
    conv, _ = await require_conversation_member(db, conversation_id, user.id)
    lines, context_text = await _recent_thread_context(db, conversation_id)
    prof = await db.get(Profile, user.id)
    lang = prof.preferred_spoken_language if prof else "en-IN"
    await check_credit_reserve(db, settings)

    user_prompt = (
        f"Conversation title: {conv.title}\nPreferred reply language: {lang}\n"
        + (f"Recent messages:\n{context_text}" if context_text else "No messages yet — draft warm opening questions.")
    )
    res = await chat.generate(
        model_id=settings.interactive_chat_model,
        messages=[
            {
                "role": "system",
                "content": (
                    "Generate 3 warm, short, culturally respectful follow-up questions for a family conversation. "
                    "Build on specific details in the recent messages, never repeat a question already asked, "
                    "and never infer emotions, mental health, or relationship quality. "
                    'Return ONLY JSON: {"questions": ["...", "...", "..."]}.'
                ),
            },
            {"role": "user", "content": user_prompt},
        ],
        max_tokens=300,
    )
    candidates: list[str] = []
    try:
        parsed = json.loads(strip_json_fence(res.text))
        items = parsed.get("questions")
        if isinstance(items, list):
            candidates = [str(x).strip() for x in items if str(x).strip()][:3]
    except json.JSONDecodeError:
        candidates = [ln.strip("- •\t ") for ln in res.text.splitlines() if ln.strip()][:3]
    if not candidates:
        candidates = ["What happened next?", "Who else in the family remembers that moment?", "Tell us a little more about that day."]

    best_pick = candidates[0]
    ranked_by = res.model_id
    if len(candidates) > 1:
        try:
            rank = await decisions.score_choices(
                text=context_text or conv.title,
                choices=candidates,
                criteria="Pick the single warmest, most specific, non-repetitive follow-up question for this family chat.",
                model_id=settings.default_decision_model,
            )
            if rank.label in candidates:
                best_pick = rank.label
                ranked_by = rank.model_id
            await record_job_run(
                db,
                job_type="relay_followup_rank",
                model_id=rank.model_id,
                status="ok",
                user_id=user.id,
                circle_id=conv.circle_id,
                latency_ms=rank.latency_ms,
                estimated_credits=0.1,
            )
        except (ProviderError, CreditExhaustedError):
            pass

    await record_job_run(
        db,
        job_type="relay_followup",
        model_id=res.model_id,
        status="ok",
        user_id=user.id,
        circle_id=conv.circle_id,
        input_tokens=res.input_tokens,
        output_tokens=res.output_tokens,
        latency_ms=res.latency_ms,
        estimated_credits=0.35,
    )
    await db.commit()
    return FollowUpSuggestionOut(suggestions=candidates, best_pick=best_pick, model_id=res.model_id, ranked_by=ranked_by)


@router.post("/conversations/{conversation_id}/pass-suggestion", response_model=PassSuggestionOut)
async def suggest_pass_the_conversation(
    conversation_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    chat: ChatModelProvider = Depends(get_relay_chat),
) -> PassSuggestionOut:
    """Suggest another existing circle member to invite into the relay (requires user approval)."""
    conv, _ = await require_conversation_member(db, conversation_id, user.id)
    cm_ids = set(
        (
            await db.execute(
                select(ConversationMember.user_id).where(ConversationMember.conversation_id == conv.id)
            )
        )
        .scalars()
        .all()
    )
    candidates = (
        await db.execute(
            select(FamilyMember, Profile)
            .join(Profile, Profile.id == FamilyMember.user_id)
            .where(FamilyMember.circle_id == conv.circle_id, FamilyMember.status == "active")
        )
    ).all()
    eligible = [(fm, prof) for fm, prof in candidates if fm.user_id not in cm_ids and fm.user_id != user.id]
    if not eligible:
        return PassSuggestionOut(
            suggested_member_id=None,
            suggested_member_name=None,
            relationship=None,
            reason="Everyone in this family circle is already part of this conversation. Invite another relative to pass the conversation along!",
            suggested_message=None,
            model_id="none",
        )

    _, context_text = await _recent_thread_context(db, conversation_id)
    roster = "\n".join(
        f"- id={fm.user_id} | name={prof.display_name or 'Member'} | relationship={fm.relationship or 'family'} | generation={fm.generation_label or 'unspecified'}"
        for fm, prof in eligible
    )
    await check_credit_reserve(db, settings)
    res = await chat.generate(
        model_id=settings.interactive_chat_model,
        messages=[
            {
                "role": "system",
                "content": (
                    "Pick one eligible family member who might enjoy joining this conversation based on the topic. "
                    "Never infer sensitive attributes or relationship quality. "
                    'Return ONLY JSON: {"memberId": "...", "reason": "...", "inviteNote": "..."}.'
                ),
            },
            {"role": "user", "content": f"Topic: {conv.title}\nRecent messages:\n{context_text}\n\nEligible members:\n{roster}"},
        ],
        max_tokens=220,
    )
    chosen_fm, chosen_prof = eligible[0]
    reason = f"{chosen_prof.display_name or 'A family member'} might enjoy hearing and adding to this story."
    invite_note = f"We were talking about {conv.title} — would you like to add your thoughts?"
    try:
        parsed = json.loads(strip_json_fence(res.text))
        cid = str(parsed.get("memberId") or "")
        match = next(((fm, prof) for fm, prof in eligible if fm.user_id == cid), None)
        if match:
            chosen_fm, chosen_prof = match
        if parsed.get("reason"):
            reason = str(parsed["reason"]).strip()[:300]
        if parsed.get("inviteNote"):
            invite_note = str(parsed["inviteNote"]).strip()[:240]
    except json.JSONDecodeError:
        pass

    await record_job_run(
        db,
        job_type="pass_suggestion",
        model_id=res.model_id,
        status="ok",
        user_id=user.id,
        circle_id=conv.circle_id,
        input_tokens=res.input_tokens,
        output_tokens=res.output_tokens,
        latency_ms=res.latency_ms,
        estimated_credits=0.3,
    )
    await db.commit()
    return PassSuggestionOut(
        suggested_member_id=chosen_fm.user_id,
        suggested_member_name=chosen_prof.display_name or "Family member",
        relationship=chosen_fm.relationship,
        reason=reason,
        suggested_message=invite_note,
        model_id=res.model_id,
    )


@router.post("/conversations/{conversation_id}/participants", response_model=ConversationOut)
async def add_conversation_participant(
    conversation_id: str,
    body: AddParticipantIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConversationOut:
    """User-approved action to pass the conversation to another active circle member."""
    conv, _ = await require_conversation_member(db, conversation_id, user.id)
    target = (
        await db.execute(
            select(FamilyMember, Profile)
            .join(Profile, Profile.id == FamilyMember.user_id)
            .where(
                FamilyMember.circle_id == conv.circle_id,
                FamilyMember.user_id == body.user_id,
                FamilyMember.status == "active",
            )
        )
    ).first()
    if target is None:
        raise NotFoundError("Family member not found in this circle.")
    fm, prof = target

    # Ensure creator is also recorded once explicit participants start getting managed.
    for uid in (user.id, fm.user_id):
        existing = await db.get(ConversationMember, (conv.id, uid))
        if existing is None:
            db.add(ConversationMember(conversation_id=conv.id, user_id=uid))

    conv.conversation_type = "relay"
    conv.updated_at = utcnow()
    note_clean = body.note.strip() if body.note and body.note.strip() else ""
    pass_text = (
        f"Conversation passed to {prof.display_name or 'a family member'} — “{note_clean}”"
        if note_clean
        else f"Conversation passed to {prof.display_name or 'a family member'} — welcome in!"
    )
    db.add(
        Message(
            conversation_id=conv.id,
            sender_id=user.id,
            message_type="system",
            text_body=pass_text,
            chain_note=note_clean or None,
            addressed_to_user_id=fm.user_id,
            processing_status="ready",
        )
    )
    await db.commit()
    return await _serialize_conversation(db, conv, user.id)

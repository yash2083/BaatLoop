"""Voice Message Chains — Pass the Conversation Forward (extends existing messages & conversations)."""

import json

from fastapi import APIRouter, BackgroundTasks, Depends
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import NotFoundError, ValidationAppError
from app.db.session import get_db
from app.models.entities import (
    Conversation,
    ConversationMember,
    FamilyMember,
    Message,
    MessageTranscript,
    MessageTranslation,
    Profile,
)
from app.schemas.api import CamelModel
from app.services.access import require_circle_member, require_conversation_member, require_message_member
from app.services.connection_score import record_connection_event
from app.services.messages.pipeline import MessageProcessingService
from app.services.sarvam.chat import ChatModelProvider, strip_json_fence
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.storage import storage_service

router = APIRouter(prefix="/chains", tags=["voice-chains"])


def get_chain_llm() -> ChatModelProvider:
    return ChatModelProvider()


class ForwardMessageIn(CamelModel):
    target_user_ids: list[str] = Field(min_length=1)
    note_question: str = Field(default="", max_length=500)
    target_conversation_id: str | None = None
    title: str | None = Field(default=None, max_length=160)


@router.get("/{conversation_id}")
async def get_chain(
    conversation_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    conv, _ = await require_conversation_member(db, conversation_id, user.id)
    msgs = (
        await db.execute(
            select(Message, Profile)
            .join(Profile, Profile.id == Message.sender_id)
            .where(Message.conversation_id == conv.id, Message.deleted_at.is_(None))
            .order_by(Message.created_at.asc())
        )
    ).all()

    items: list[dict[str, object]] = []
    for m, sender in msgs:
        if m.message_type == "system":
            continue
        tr = (
            await db.execute(
                select(MessageTranscript)
                .where(MessageTranscript.message_id == m.id)
                .order_by(MessageTranscript.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        tl = (
            await db.execute(
                select(MessageTranslation)
                .where(MessageTranslation.message_id == m.id, MessageTranslation.status == "ready")
                .order_by(MessageTranslation.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        audio_url = (
            await storage_service.create_signed_url("message-audio", m.original_audio_path)
            if m.original_audio_path
            else None
        )
        addr = await db.get(Profile, m.addressed_to_user_id) if m.addressed_to_user_id else None
        items.append(
            {
                "id": m.id,
                "senderId": m.sender_id,
                "senderName": sender.display_name or "Family member",
                "type": m.message_type,
                "textBody": m.text_body,
                "audioUrl": audio_url,
                "durationSec": m.duration_sec,
                "sourceLanguage": m.source_language or "en-IN",
                "transcript": tr.transcript_text if tr else None,
                "translatedText": tl.translated_text if tl else None,
                "replyToMessageId": m.reply_to_message_id,
                "forwardedFromMessageId": m.forwarded_from_message_id,
                "chainNote": m.chain_note,
                "addressedToUserId": m.addressed_to_user_id,
                "addressedToName": addr.display_name if addr else None,
                "processingStatus": m.processing_status,
                "createdAt": m.created_at.isoformat(),
            }
        )
    return {"conversationId": conv.id, "circleId": conv.circle_id, "title": conv.title, "items": items}


@router.post("/messages/{message_id}/forward", status_code=201)
async def forward_message_in_chain(
    message_id: str,
    body: ForwardMessageIn,
    background_tasks: BackgroundTasks,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Forward ONLY the single authorized message + personal question note (never leaks sibling private messages)."""
    src_msg, src_conv, _ = await require_message_member(db, message_id, user.id)
    active_ids = set(
        (
            await db.execute(
                select(FamilyMember.user_id).where(
                    FamilyMember.circle_id == src_conv.circle_id, FamilyMember.status == "active"
                )
            )
        )
        .scalars()
        .all()
    )
    recipients = [uid for uid in dict.fromkeys(body.target_user_ids) if uid in active_ids and uid != user.id]
    if not recipients:
        raise ValidationAppError("Select at least one active family member in this circle.")

    if body.target_conversation_id:
        target_conv = await db.get(Conversation, body.target_conversation_id)
        if target_conv is None or target_conv.circle_id != src_conv.circle_id:
            raise NotFoundError("Target conversation not found in this circle.")
        await require_conversation_member(db, target_conv.id, user.id)
    else:
        target_conv = Conversation(
            circle_id=src_conv.circle_id,
            title=(body.title or f"Chain: {src_conv.title[:100]}").strip()[:160],
            conversation_type="relay",
            created_by=user.id,
        )
        db.add(target_conv)
        await db.flush()
        db.add(ConversationMember(conversation_id=target_conv.id, user_id=user.id))

    existing_members = set(
        (
            await db.execute(
                select(ConversationMember.user_id).where(ConversationMember.conversation_id == target_conv.id)
            )
        )
        .scalars()
        .all()
    )
    for uid in recipients:
        if uid not in existing_members:
            db.add(ConversationMember(conversation_id=target_conv.id, user_id=uid))

    # Preserve ONLY the forwarded message's own audio/text + explicit personal note.
    # Copy the audio file to its own storage object so deleting the original never breaks this copy.
    pending_states = {"queued", "transcribing", "translating", "generating_audio"}
    needs_pipeline = src_msg.message_type == "voice" and src_msg.processing_status in pending_states
    forwarded = Message(
        conversation_id=target_conv.id,
        sender_id=user.id,
        message_type=src_msg.message_type if src_msg.message_type in ("voice", "text") else "text",
        text_body=src_msg.text_body,
        original_audio_path=None,
        duration_sec=src_msg.duration_sec,
        source_language=src_msg.source_language,
        processing_status="queued" if needs_pipeline else src_msg.processing_status,
        forwarded_from_message_id=src_msg.id,
        chain_note=body.note_question.strip() or None,
        addressed_to_user_id=recipients[0],
    )
    db.add(forwarded)
    await db.flush()

    if src_msg.original_audio_path:
        raw_audio = await storage_service.get_bytes("message-audio", src_msg.original_audio_path)
        if raw_audio is not None:
            orig_ext = src_msg.original_audio_path.rsplit(".", 1)[-1].lower() if "." in src_msg.original_audio_path else "webm"
            copy_key = storage_service.build_key(src_conv.circle_id, forwarded.id, f"forwarded.{orig_ext}")
            ctype = {
                "m4a": "audio/mp4",
                "mp4": "audio/mp4",
                "ogg": "audio/ogg",
                "mp3": "audio/mpeg",
                "wav": "audio/wav",
                "aac": "audio/aac",
            }.get(orig_ext, "audio/webm")
            await storage_service.put_bytes("message-audio", copy_key, raw_audio, ctype)
            forwarded.original_audio_path = copy_key

    # Copy transcript AND existing ready translations of THIS single forwarded message only.
    tr = (
        await db.execute(
            select(MessageTranscript)
            .where(MessageTranscript.message_id == src_msg.id)
            .order_by(MessageTranscript.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if tr is not None:
        db.add(
            MessageTranscript(
                message_id=forwarded.id,
                transcript_text=tr.transcript_text,
                language_code=tr.language_code,
                transcript_kind=tr.transcript_kind,
                provider_model=tr.provider_model,
            )
        )
    src_translations = (
        await db.execute(
            select(MessageTranslation).where(
                MessageTranslation.message_id == src_msg.id,
                MessageTranslation.status == "ready",
            )
        )
    ).scalars().all()
    for stl in src_translations:
        db.add(
            MessageTranslation(
                message_id=forwarded.id,
                recipient_language=stl.recipient_language,
                translated_text=stl.translated_text,
                translation_model=stl.translation_model,
                style=stl.style,
                status="ready",
            )
        )

    await record_connection_event(
        db,
        circle_id=src_conv.circle_id,
        user_id=user.id,
        event_type="chain_forwarded",
        ref_id=forwarded.id,
        verification="verified",
    )
    await db.commit()
    if needs_pipeline and forwarded.original_audio_path:
        background_tasks.add_task(MessageProcessingService().process_voice_message, forwarded.id)
    return {
        "conversationId": target_conv.id,
        "messageId": forwarded.id,
        "recipientsAdded": recipients,
        "noteQuestion": forwarded.chain_note,
    }


@router.post("/{conversation_id}/summary")
async def summarize_chain(
    conversation_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    llm: ChatModelProvider = Depends(get_chain_llm),
) -> dict[str, object]:
    """Summarize a voice message chain and optionally suggest starting a group call (never auto-calls)."""
    conv, _ = await require_conversation_member(db, conversation_id, user.id)
    rows = (
        await db.execute(
            select(Message, Profile)
            .join(Profile, Profile.id == Message.sender_id)
            .where(Message.conversation_id == conv.id, Message.deleted_at.is_(None))
            .order_by(Message.created_at.asc())
            .limit(20)
        )
    ).all()
    lines: list[str] = []
    senders: set[str] = set()
    for m, sender in rows:
        if m.message_type == "system":
            continue
        senders.add(m.sender_id)
        tr = (
            await db.execute(
                select(MessageTranscript.transcript_text)
                .where(MessageTranscript.message_id == m.id)
                .order_by(MessageTranscript.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        txt = (tr or m.text_body or "").strip()
        if m.chain_note:
            txt = f"(Forwarded with question: {m.chain_note}) {txt}".strip()
        if txt:
            lines.append(f"- {sender.display_name or 'Member'}: {txt[:220]}")
    if not lines:
        return {
            "summary": "This voice chain doesn't have enough messages or transcripts yet to summarize.",
            "followUpQuestion": "Add a voice note to kick off the story!",
            "suggestGroupCall": False,
            "groupCallReason": None,
        }

    await check_credit_reserve(db, settings)
    res = await llm.generate(
        model_id=settings.interactive_chat_model,
        messages=[
            {
                "role": "system",
                "content": (
                    "Summarize this family voice-message chain concisely based ONLY on the provided lines. "
                    "Suggest a group family call ONLY if multiple people contributed rich stories or differing memories. "
                    'Return ONLY JSON: {"summary": "...", "followUpQuestion": "...", "suggestGroupCall": true, "groupCallReason": "..."}.'
                ),
            },
            {"role": "user", "content": f"Topic: {conv.title}\nUnique contributors: {len(senders)}\n\n" + "\n".join(lines)},
        ],
        max_tokens=300,
    )
    summary = "Family members shared connected updates in this chain."
    follow = "Who else in the family might remember this moment?"
    suggest_call = len(senders) >= 2
    call_reason: str | None = "Multiple family members shared memories — a quick group call could bring everyone together." if suggest_call else None
    try:
        parsed = json.loads(strip_json_fence(res.text))
        if parsed.get("summary"):
            summary = str(parsed["summary"]).strip()[:500]
        if parsed.get("followUpQuestion"):
            follow = str(parsed["followUpQuestion"]).strip()[:240]
        if isinstance(parsed.get("suggestGroupCall"), bool):
            suggest_call = parsed["suggestGroupCall"] and len(senders) >= 2
        if parsed.get("groupCallReason"):
            call_reason = str(parsed["groupCallReason"]).strip()[:240] if suggest_call else None
    except json.JSONDecodeError:
        pass

    await record_job_run(
        db,
        job_type="chain_summary",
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
    return {
        "summary": summary,
        "followUpQuestion": follow,
        "suggestGroupCall": suggest_call,
        "groupCallReason": call_reason,
    }

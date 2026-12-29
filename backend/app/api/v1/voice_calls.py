import hashlib
import json
import secrets
from datetime import timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, Header, Query, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import AppError, ForbiddenError, NotFoundError, ProviderError, ValidationAppError
from app.core.logging import logger
from app.db.base import utcnow
from app.db.session import get_db
from app.models.entities import (
    Conversation,
    FamilyMember,
    FamilyMemberCallSettings,
    Message,
    Profile,
    UserVerifiedPhone,
    VoiceCall,
    VoiceCallWebhookEvent,
    WhatsAppLink,
)
from app.schemas.api import (
    CallerPhoneOut,
    CallerPhoneRegisterIn,
    CallerPhoneVerifyIn,
    FamilyMemberCallSettingsOut,
    FamilyMemberCallSettingsPatch,
    TranscriptTurnOut,
    VoiceCallCapabilitiesOut,
    VoiceCallCreateIn,
    VoiceCallOut,
)
from app.services.access import require_circle_member
from app.services.sarvam.chat import ChatModelProvider
from app.services.sarvam.client import check_credit_reserve, record_job_run
from app.services.sarvam.voice_agents import (
    CALL_PURPOSE_LABELS,
    VoiceAgentsService,
    format_e164,
    is_within_calling_hours,
    mask_phone_e164,
    verify_sarvam_webhook_auth,
)

router = APIRouter(tags=["voice-calls"])
_MAX_OTP_ATTEMPTS = 5
_otp_failures: dict[tuple[str, str], int] = {}


def get_voice_agents_service() -> VoiceAgentsService:
    return VoiceAgentsService()


def get_call_summary_chat() -> ChatModelProvider:
    return ChatModelProvider()


def _hash_code(code: str) -> str:
    return hashlib.sha256(code.strip().encode("utf-8")).hexdigest()


def _normalize_transcript(raw: Any) -> list[dict[str, str]]:
    if not isinstance(raw, list):
        return []
    turns: list[dict[str, str]] = []
    for item in raw:
        if isinstance(item, dict):
            role = str(item.get("role") or item.get("speaker") or "speaker").strip()[:32]
            text = str(item.get("text") or item.get("message") or item.get("content") or "").strip()
            if text:
                turns.append({"role": role, "text": text[:2000]})
    return turns


async def _serialize_call(
    db: AsyncSession,
    call: VoiceCall,
) -> VoiceCallOut:
    recipient_phone: str | None = None
    if call.family_member_id:
        mcs = await db.get(FamilyMemberCallSettings, call.family_member_id)
        if mcs and mcs.phone_e164:
            recipient_phone = mask_phone_e164(mcs.phone_e164)
    uvp = await db.get(UserVerifiedPhone, call.user_id)
    caller_phone = mask_phone_e164(uvp.phone_e164) if uvp and uvp.verified else None

    transcript_turns: list[TranscriptTurnOut] | None = None
    if call.retention_consent and isinstance(call.transcript_json, list):
        transcript_turns = [
            TranscriptTurnOut(role=str(t.get("role") or "speaker"), text=str(t.get("text") or ""))
            for t in call.transcript_json
            if isinstance(t, dict) and t.get("text")
        ]

    return VoiceCallOut(
        id=call.id,
        circle_id=call.circle_id,
        conversation_id=call.conversation_id,
        family_member_id=call.family_member_id,
        recipient_name=call.recipient_display_name,
        recipient_phone_masked=recipient_phone,
        caller_phone_masked=caller_phone,
        call_mode=call.call_mode,  # type: ignore[arg-type]
        sarvam_attempt_id=call.sarvam_attempt_id,
        sarvam_interaction_id=call.sarvam_interaction_id,
        agent_id=call.agent_id,
        agent_version=call.agent_version,
        preferred_language=call.preferred_language,
        call_purpose=call.call_purpose,
        initial_context=call.initial_context,
        status=call.status,  # type: ignore[arg-type]
        transfer_status=call.transfer_status,  # type: ignore[arg-type]
        duration_seconds=call.duration_seconds,
        transcript_available=bool(transcript_turns),
        transcript=transcript_turns,
        summary=call.summary,
        failure_reason=call.failure_reason,
        retention_consent=call.retention_consent,
        initiated_at=call.initiated_at.isoformat(),
        completed_at=call.completed_at.isoformat() if call.completed_at else None,
        created_at=call.created_at.isoformat(),
    )


async def _find_family_member(db: AsyncSession, member_ref: str) -> FamilyMember | None:
    fm = await db.get(FamilyMember, member_ref)
    if fm is not None:
        return fm
    return (
        await db.execute(
            select(FamilyMember)
            .where(FamilyMember.user_id == member_ref, FamilyMember.status == "active")
            .order_by(FamilyMember.joined_at.desc())
        )
    ).scalars().first()


@router.get("/voice-calls/capabilities", response_model=VoiceCallCapabilitiesOut)
async def get_capabilities(
    _user: AuthUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> VoiceCallCapabilitiesOut:
    return VoiceCallCapabilitiesOut(
        configured=settings.voice_calls_configured,
        live_calls_enabled=settings.enable_live_calls,
        telephony_provider=settings.sarvam_voice_telephony_provider,
        transfer_supported=settings.voice_transfer_supported,
        transfer_block_reason=settings.voice_transfer_block_reason,
        missing_config=settings.voice_calls_missing_config,
        max_duration_seconds=settings.sarvam_max_call_duration_seconds,
        calls_per_hour_limit=settings.sarvam_calls_per_user_per_hour,
        webhook_configured=bool(
            settings.sarvam_call_webhook_url.strip()
            and (settings.sarvam_call_webhook_token.strip() or settings.sarvam_call_webhook_secret.strip())
        ),
        pricing_note="Sarvam Voice Agents: ₹3.50/min (60s pulse); Vobiz PSTN forwarding: ₹0.40/30s pulse (excl. GST).",
    )


@router.get("/voice-calls/phone", response_model=CallerPhoneOut)
async def get_caller_phone(
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CallerPhoneOut:
    uvp = await db.get(UserVerifiedPhone, user.id)
    wa = (await db.execute(select(WhatsAppLink).where(WhatsAppLink.user_id == user.id))).scalar_one_or_none()
    wa_ok = bool(wa and wa.verified and wa.phone_e164)
    wa_masked = mask_phone_e164(format_e164(wa.phone_e164)) if wa_ok and wa else None
    if uvp is None:
        return CallerPhoneOut(
            linked=False,
            whatsapp_verified_available=wa_ok,
            whatsapp_phone_masked=wa_masked,
        )
    return CallerPhoneOut(
        linked=True,
        phone_masked=mask_phone_e164(uvp.phone_e164),
        verified=uvp.verified,
        verification_source=uvp.verification_source,
        whatsapp_verified_available=wa_ok,
        whatsapp_phone_masked=wa_masked,
    )


@router.post("/voice-calls/phone", response_model=CallerPhoneOut)
async def register_caller_phone(
    body: CallerPhoneRegisterIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> CallerPhoneOut:
    try:
        phone_e164 = format_e164(body.phone)
    except ValueError as exc:
        raise ValidationAppError(str(exc)) from exc

    code = f"{secrets.randbelow(900000) + 100000}"
    uvp = await db.get(UserVerifiedPhone, user.id)
    if uvp is None:
        uvp = UserVerifiedPhone(
            user_id=user.id,
            phone_e164=phone_e164,
            verified=False,
            verification_code_hash=_hash_code(code),
            verification_expires_at=utcnow() + timedelta(minutes=15),
            verification_source="otp",
        )
        db.add(uvp)
    else:
        uvp.phone_e164 = phone_e164
        uvp.verified = False
        uvp.verified_at = None
        uvp.verification_code_hash = _hash_code(code)
        uvp.verification_expires_at = utcnow() + timedelta(minutes=15)
        uvp.verification_source = "otp"
    await db.commit()
    wa = (await db.execute(select(WhatsAppLink).where(WhatsAppLink.user_id == user.id))).scalar_one_or_none()
    wa_ok = bool(wa and wa.verified and wa.phone_e164)
    return CallerPhoneOut(
        linked=True,
        phone_masked=mask_phone_e164(phone_e164),
        verified=False,
        verification_source="otp",
        whatsapp_verified_available=wa_ok,
        whatsapp_phone_masked=mask_phone_e164(format_e164(wa.phone_e164)) if wa_ok and wa else None,
        dev_verification_code=None if settings.is_production else code,
    )


@router.post("/voice-calls/phone/verify", response_model=CallerPhoneOut)
async def verify_caller_phone(
    body: CallerPhoneVerifyIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CallerPhoneOut:
    uvp = await db.get(UserVerifiedPhone, user.id)
    wa = (await db.execute(select(WhatsAppLink).where(WhatsAppLink.user_id == user.id))).scalar_one_or_none()
    if body.use_whatsapp:
        if wa is None or not wa.verified or not wa.phone_e164:
            raise ValidationAppError("No verified WhatsApp phone number found on your account.")
        wa_e164 = format_e164(wa.phone_e164)
        if uvp is None:
            uvp = UserVerifiedPhone(
                user_id=user.id,
                phone_e164=wa_e164,
                verified=True,
                verified_at=utcnow(),
                verification_source="whatsapp_sync",
            )
            db.add(uvp)
        else:
            uvp.phone_e164 = wa_e164
            uvp.verified = True
            uvp.verified_at = utcnow()
            uvp.verification_code_hash = None
            uvp.verification_expires_at = None
            uvp.verification_source = "whatsapp_sync"
        await db.commit()
        return CallerPhoneOut(
            linked=True,
            phone_masked=mask_phone_e164(wa_e164),
            verified=True,
            verification_source="whatsapp_sync",
            whatsapp_verified_available=True,
            whatsapp_phone_masked=mask_phone_e164(wa_e164),
        )

    if uvp is None or not uvp.verification_code_hash or not uvp.verification_expires_at:
        raise ValidationAppError("Register your phone number first before verifying.")
    expires_at = uvp.verification_expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < utcnow():
        raise ValidationAppError("Verification code has expired. Request a new code.")
    if not body.code or not secrets.compare_digest(uvp.verification_code_hash, _hash_code(body.code)):
        key = (user.id, uvp.verification_code_hash)
        failures = _otp_failures.get(key, 0) + 1
        if failures >= _MAX_OTP_ATTEMPTS:
            _otp_failures.pop(key, None)
            uvp.verification_code_hash = None
            uvp.verification_expires_at = None
            await db.commit()
            raise ValidationAppError("Too many wrong verification codes. Please request a new code.")
        _otp_failures[key] = failures
        raise ValidationAppError("Invalid verification code.")

    _otp_failures.pop((user.id, uvp.verification_code_hash), None)
    uvp.verified = True
    uvp.verified_at = utcnow()
    uvp.verification_code_hash = None
    uvp.verification_expires_at = None
    await db.commit()
    wa_ok = bool(wa and wa.verified and wa.phone_e164)
    return CallerPhoneOut(
        linked=True,
        phone_masked=mask_phone_e164(uvp.phone_e164),
        verified=True,
        verification_source=uvp.verification_source,
        whatsapp_verified_available=wa_ok,
        whatsapp_phone_masked=mask_phone_e164(format_e164(wa.phone_e164)) if wa_ok and wa else None,
    )


@router.patch("/family-members/{member_id}/call-settings", response_model=FamilyMemberCallSettingsOut)
async def update_family_member_call_settings(
    member_id: str,
    patch: FamilyMemberCallSettingsPatch,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FamilyMemberCallSettingsOut:
    fm = await _find_family_member(db, member_id)
    if fm is None or fm.status != "active":
        raise NotFoundError("Family member not found.")
    actor = await require_circle_member(db, fm.circle_id, user.id)
    if fm.user_id != user.id and actor.role not in ("owner", "admin"):
        raise ForbiddenError("Only this member or a circle admin can update calling settings.")

    mcs = await db.get(FamilyMemberCallSettings, fm.id)
    if mcs is None:
        mcs = FamilyMemberCallSettings(family_member_id=fm.id)
        db.add(mcs)
    if patch.phone is not None:
        cleaned = patch.phone.strip()
        if not cleaned:
            mcs.phone_e164 = None
            mcs.phone_verified = False
        else:
            try:
                mcs.phone_e164 = format_e164(cleaned)
            except ValueError as exc:
                raise ValidationAppError(str(exc)) from exc
            mcs.phone_verified = False
    if patch.timezone is not None:
        mcs.timezone = patch.timezone.strip() or "Asia/Kolkata"
    if patch.calling_hours_start is not None:
        mcs.calling_hours_start = patch.calling_hours_start
    if patch.calling_hours_end is not None:
        mcs.calling_hours_end = patch.calling_hours_end
    if patch.do_not_call is not None:
        mcs.do_not_call = patch.do_not_call
    if patch.allow_transcript_retention is not None:
        mcs.allow_transcript_retention = patch.allow_transcript_retention
    if patch.allow_recording is not None:
        mcs.allow_recording = patch.allow_recording
    await db.commit()
    await db.refresh(mcs)
    return FamilyMemberCallSettingsOut(
        has_phone=bool(mcs.phone_e164),
        phone_masked=mask_phone_e164(mcs.phone_e164),
        phone_verified=mcs.phone_verified,
        timezone=mcs.timezone,
        calling_hours_start=mcs.calling_hours_start,
        calling_hours_end=mcs.calling_hours_end,
        do_not_call=mcs.do_not_call,
        allow_transcript_retention=mcs.allow_transcript_retention,
        allow_recording=mcs.allow_recording,
    )


@router.post("/voice-calls", response_model=VoiceCallOut, status_code=201)
async def initiate_voice_call(
    body: VoiceCallCreateIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    voice_service: VoiceAgentsService = Depends(get_voice_agents_service),
) -> VoiceCallOut:
    # 1) Explicit confirmation gates.
    if not body.confirm_authorized:
        raise ValidationAppError("You must confirm you are authorised to contact this family member.")
    if body.call_purpose not in CALL_PURPOSE_LABELS:
        raise ValidationAppError("Select a valid call purpose.")
    if body.call_mode == "connect_me" and not body.confirm_transfer_phone:
        raise ValidationAppError("Confirm your verified phone number before starting a Connect Me call.")

    # 2) Resolve recipient family member & enforce circle access (never trust frontend phone numbers).
    fm = await _find_family_member(db, body.family_member_id)
    if fm is None or fm.status != "active":
        raise NotFoundError("Family member not found.")
    await require_circle_member(db, fm.circle_id, user.id)
    if fm.user_id == user.id:
        raise ValidationAppError("Choose another family member to call.")

    recipient_profile = await db.get(Profile, fm.user_id)
    caller_profile = await db.get(Profile, user.id)
    recipient_name = (recipient_profile.display_name if recipient_profile else "") or "Family member"
    caller_name = (caller_profile.display_name if caller_profile else "") or user.display_name or "Family member"

    mcs = await db.get(FamilyMemberCallSettings, fm.id)
    if mcs is None or not mcs.phone_e164:
        raise ValidationAppError("Add a valid phone number for this family member before calling.")
    if mcs.do_not_call:
        raise ForbiddenError("This family member has Do Not Call enabled.")
    try:
        recipient_phone = format_e164(mcs.phone_e164)
    except ValueError as exc:
        raise ValidationAppError(f"Recipient phone number is invalid: {exc}") from exc

    # 3) Local calling-hours guardrail (default 09:00–20:00 in recipient timezone).
    allowed_hours, hours_msg = is_within_calling_hours(mcs.timezone, mcs.calling_hours_start, mcs.calling_hours_end)
    if not allowed_hours:
        raise ForbiddenError(hours_msg)

    # 4) Initiating caller verified phone required for Connect Me dynamic transfer.
    caller_phone: str | None = None
    if body.call_mode == "connect_me":
        uvp = await db.get(UserVerifiedPhone, user.id)
        if uvp is None or not uvp.verified or not uvp.phone_e164:
            raise ValidationAppError("Verify your own phone number first to use Connect Me call transfer.")
        try:
            caller_phone = format_e164(uvp.phone_e164)
        except ValueError as exc:
            raise ValidationAppError(f"Your verified phone number is invalid: {exc}") from exc

    # 5) Validate live calling & telephony transfer capability BEFORE creating a call attempt.
    voice_service.validate_call_config(call_mode=body.call_mode)

    # 6) Rate limit & credit reserve guardrail.
    one_hour_ago = utcnow() - timedelta(hours=1)
    recent_calls = int(
        (
            await db.execute(
                select(func.count(VoiceCall.id)).where(
                    VoiceCall.user_id == user.id,
                    VoiceCall.created_at >= one_hour_ago,
                )
            )
        ).scalar_one()
        or 0
    )
    if recent_calls >= settings.sarvam_calls_per_user_per_hour:
        raise AppError(
            429,
            "rate_limited",
            f"Call limit reached ({settings.sarvam_calls_per_user_per_hour} calls per hour). Please wait before calling again.",
        )
    await check_credit_reserve(db, settings)

    # Validate optional conversation link belongs to same circle.
    conversation_id = body.conversation_id
    if conversation_id:
        conv = await db.get(Conversation, conversation_id)
        if conv is None or conv.circle_id != fm.circle_id:
            conversation_id = None

    retention = bool(body.allow_transcript_retention and mcs.allow_transcript_retention)
    call = VoiceCall(
        circle_id=fm.circle_id,
        conversation_id=conversation_id,
        user_id=user.id,
        family_member_id=fm.id,
        recipient_display_name=recipient_name,
        call_mode=body.call_mode,
        preferred_language=body.preferred_language,
        call_purpose=body.call_purpose,
        initial_context=(body.initial_context or "").strip()[:500] or None,
        status="preparing",
        transfer_status="not_attempted" if body.call_mode == "connect_me" else "not_applicable",
        retention_consent=retention,
        consent_confirmed_at=utcnow(),
        initiated_at=utcnow(),
    )
    db.add(call)
    await db.commit()
    await db.refresh(call)

    # 7) Place real outbound call via Sarvam Instant Outbound API.
    try:
        res = await voice_service.initiate_outbound_call(
            call_id=call.id,
            call_mode=body.call_mode,
            initiator_name=caller_name,
            recipient_name=recipient_name,
            recipient_phone_e164=recipient_phone,
            caller_phone_e164=caller_phone,
            preferred_language=body.preferred_language,
            call_purpose=body.call_purpose,
            initial_context=call.initial_context or "",
        )
    except ProviderError as exc:
        call.status = "failed"
        call.failure_reason = exc.message
        call.completed_at = utcnow()
        await record_job_run(
            db,
            job_type=f"voice_call:{body.call_mode}",
            model_id="samvaad-voice-agent",
            status="failed",
            user_id=user.id,
            circle_id=fm.circle_id,
            error_code=exc.code,
        )
        await db.commit()
        raise

    call.sarvam_attempt_id = res.attempt_id
    call.agent_id = res.agent_id
    call.agent_version = res.agent_version
    call.status = "submitted"
    await record_job_run(
        db,
        job_type=f"voice_call:{body.call_mode}",
        model_id="samvaad-voice-agent",
        status="submitted",
        user_id=user.id,
        circle_id=fm.circle_id,
        latency_ms=res.latency_ms,
        estimated_credits=3.5,
        idempotency_key=f"voice:{res.attempt_id}",
    )
    await db.commit()
    await db.refresh(call)
    return await _serialize_call(db, call)


@router.get("/voice-calls", response_model=list[VoiceCallOut])
async def list_voice_calls(
    circle_id: str | None = Query(default=None, alias="circleId"),
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[VoiceCallOut]:
    stmt = select(VoiceCall).where(VoiceCall.user_id == user.id)
    if circle_id:
        await require_circle_member(db, circle_id, user.id)
        stmt = stmt.where(VoiceCall.circle_id == circle_id)
    rows = list((await db.execute(stmt.order_by(VoiceCall.created_at.desc()).limit(50))).scalars().all())
    return [await _serialize_call(db, row) for row in rows]


@router.get("/voice-calls/{call_id}", response_model=VoiceCallOut)
async def get_voice_call(
    call_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> VoiceCallOut:
    call = await db.get(VoiceCall, call_id)
    if call is None:
        raise NotFoundError("Call not found.")
    await require_circle_member(db, call.circle_id, user.id)
    if call.user_id != user.id:
        raise ForbiddenError("You can only view calls you initiated.")
    return await _serialize_call(db, call)


@router.post("/voice-calls/{call_id}/cancel", response_model=VoiceCallOut)
async def cancel_voice_call(
    call_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> VoiceCallOut:
    call = await db.get(VoiceCall, call_id)
    if call is None:
        raise NotFoundError("Call not found.")
    if call.user_id != user.id:
        raise ForbiddenError("Only the caller can cancel this call.")
    if call.status == "preparing" and not call.sarvam_attempt_id:
        call.status = "cancelled"
        call.completed_at = utcnow()
        await db.commit()
        await db.refresh(call)
        return await _serialize_call(db, call)
    raise AppError(
        409,
        "cancel_not_supported",
        "This call has already been submitted to Sarvam Voice Agents, and the Instant Outbound API does not expose a cancel endpoint.",
    )


@router.delete("/voice-calls/{call_id}/content", response_model=VoiceCallOut)
async def delete_voice_call_content(
    call_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> VoiceCallOut:
    call = await db.get(VoiceCall, call_id)
    if call is None:
        raise NotFoundError("Call not found.")
    if call.user_id != user.id:
        raise ForbiddenError("Only the caller can delete stored transcript or summary content.")
    call.transcript_json = None
    call.summary = None
    await db.commit()
    await db.refresh(call)
    return await _serialize_call(db, call)


@router.post("/webhooks/sarvam/instant-outbound")
async def sarvam_instant_outbound_webhook(
    request: Request,
    token: str | None = Query(default=None),
    sarvam_signature: str | None = Header(default=None, alias="Sarvam-Signature"),
    x_webhook_token: str | None = Header(default=None, alias="X-Webhook-Token"),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    voice_service: VoiceAgentsService = Depends(get_voice_agents_service),
    chat: ChatModelProvider = Depends(get_call_summary_chat),
) -> dict[str, object]:
    raw_body = await request.body()
    if not verify_sarvam_webhook_auth(
        raw_body=raw_body,
        signature_header=sarvam_signature,
        query_token=token,
        header_token=x_webhook_token,
        settings=settings,
    ):
        raise ForbiddenError("Invalid webhook authentication.")

    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except ValueError as exc:
        raise ValidationAppError("Invalid JSON webhook payload.") from exc

    attempt_id = str(payload.get("attempt_id") or "").strip()
    status = str(payload.get("status") or "").strip().lower()
    if not attempt_id or status not in ("connected", "no_answer", "busy", "failed"):
        raise ValidationAppError("Webhook payload missing valid attempt_id or status.")

    event_hash = hashlib.sha256(raw_body).hexdigest()
    duplicate = (
        await db.execute(select(VoiceCallWebhookEvent).where(VoiceCallWebhookEvent.event_hash == event_hash))
    ).scalar_one_or_none()
    if duplicate is not None:
        return {"ok": True, "duplicate": True, "attemptId": attempt_id}

    call = (
        await db.execute(select(VoiceCall).where(VoiceCall.sarvam_attempt_id == attempt_id))
    ).scalar_one_or_none()
    db.add(VoiceCallWebhookEvent(attempt_id=attempt_id, event_hash=event_hash, status=status))
    if call is None:
        await db.commit()
        logger.warning("Webhook received for unknown attempt_id", extra={"action": "voice_webhook_unknown", "status": status})
        return {"ok": True, "correlated": False, "attemptId": attempt_id}

    duration = payload.get("duration")
    if isinstance(duration, (int, float)) and duration >= 0:
        call.duration_seconds = int(round(duration))
    interaction_id = payload.get("interaction_id")
    if interaction_id:
        call.sarvam_interaction_id = str(interaction_id)
    failure_reason = payload.get("failure_reason")
    if failure_reason:
        call.failure_reason = str(failure_reason)[:400]

    final_vars = payload.get("final_agent_variables") if isinstance(payload.get("final_agent_variables"), dict) else {}
    turns = _normalize_transcript(payload.get("interaction_transcript"))

    # Determine honest transfer status (never treat `connected` alone as proof of human transfer).
    if status == "connected":
        if call.call_mode == "connect_me":
            agreed = str(final_vars.get("recipient_agreed_to_transfer") or "").strip().lower()
            attempted = str(final_vars.get("transfer_attempted") or "").strip().lower()
            completed_var = str(final_vars.get("transfer_completed") or "").strip().lower()
            if agreed in ("no", "false", "declined"):
                call.transfer_status = "declined"
                call.status = "completed"
            elif completed_var in ("yes", "true", "succeeded"):
                call.transfer_status = "succeeded"
                call.status = "transferred"
            elif completed_var in ("no", "false", "failed", "no_answer", "busy"):
                call.transfer_status = "failed"
                call.status = "transfer_unsuccessful"
            else:
                # Attempt honest verification via Sarvam Analytics API (CALL_TRANSFER end reason).
                verified = (
                    await voice_service.verify_transfer_via_analytics(call.sarvam_interaction_id or "")
                    if call.sarvam_interaction_id
                    else None
                )
                if verified == "succeeded":
                    call.transfer_status = "succeeded"
                    call.status = "transferred"
                elif verified == "failed":
                    call.transfer_status = "failed"
                    call.status = "transfer_unsuccessful"
                elif verified == "pending_verification" or attempted in ("yes", "true"):
                    call.transfer_status = "pending_verification"
                    call.status = "connected"
                else:
                    call.transfer_status = "unverified"
                    call.status = "connected"
        else:
            call.transfer_status = "not_applicable"
            call.status = "completed"
    else:
        call.status = status
        if call.call_mode == "connect_me":
            call.transfer_status = "not_attempted"

    # Store raw transcript ONLY when explicit retention consent was granted.
    if call.retention_consent and turns:
        call.transcript_json = turns

    # Generate concise summary from permitted turns or callback_message.
    callback_msg = str(final_vars.get("callback_message") or "").strip()
    if status == "connected" and (turns or callback_msg):
        if call.call_mode == "connect_me" and call.transfer_status == "declined":
            call.summary = (
                f"{call.recipient_display_name} declined to connect right now."
                + (f" Message left: {callback_msg[:240]}" if callback_msg else "")
            )
        elif call.call_mode == "ai_checkin" or callback_msg:
            if turns and settings.sarvam_configured:
                try:
                    snippet = "\n".join(f"{t['role']}: {t['text']}" for t in turns[:16])[:2000]
                    sres = await chat.generate(
                        model_id="sarvam-105b-conversations",
                        messages=[
                            {
                                "role": "system",
                                "content": (
                                    "Summarize this family phone call in 1-2 brief, factual sentences. "
                                    "Do not infer emotions, mental health, or relationship quality."
                                ),
                            },
                            {"role": "user", "content": snippet},
                        ],
                        max_tokens=160,
                    )
                    call.summary = sres.text.strip()[:600]
                except Exception:
                    call.summary = callback_msg[:400] if callback_msg else f"AI Family Check-in completed ({call.duration_seconds or 0}s)."
            else:
                call.summary = callback_msg[:400] if callback_msg else f"Call completed ({call.duration_seconds or 0}s)."
        elif call.transfer_status == "succeeded":
            call.summary = f"Connected {call.recipient_display_name} to your verified phone."
        elif call.transfer_status == "failed":
            call.summary = f"{call.recipient_display_name} answered, but the transfer to your phone did not connect."
        else:
            call.summary = f"{call.recipient_display_name} answered. Human transfer outcome could not be verified yet."

    # Post clearly labelled summary message in the linked conversation for AI Family Check-in.
    if (
        call.call_mode == "ai_checkin"
        and call.conversation_id
        and call.summary
        and call.webhook_last_event_at is None
    ):
        db.add(
            Message(
                conversation_id=call.conversation_id,
                sender_id=call.user_id,
                message_type="system",
                text_body=f"[AI Family Check-in · {call.recipient_display_name}] {call.summary}",
                source_language=call.preferred_language,
                processing_status="ready",
            )
        )

    call.webhook_last_event_at = utcnow()
    call.completed_at = utcnow()
    await db.commit()
    return {
        "ok": True,
        "correlated": True,
        "callId": call.id,
        "status": call.status,
        "transferStatus": call.transfer_status,
    }

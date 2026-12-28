from datetime import date, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Enum as SAEnum,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UUIDString, new_id, utcnow

JSON_DOC = JSON().with_variant(JSONB(), "postgresql")
CIRCLE_ROLE_ENUM = SAEnum("owner", "admin", "member", name="circle_role", create_type=False)
MEMBER_STATUS_ENUM = SAEnum("invited", "active", "removed", name="member_status", create_type=False)
MESSAGE_TYPE_ENUM = SAEnum("voice", "text", "system", name="message_type", create_type=False)
PROCESSING_STATUS_ENUM = SAEnum(
    "queued", "transcribing", "translating", "generating_audio", "ready", "partial", "failed",
    name="processing_status", create_type=False,
)
TRANSCRIPT_KIND_ENUM = SAEnum("raw", "dictated", name="transcript_kind", create_type=False)
VARIANT_STATUS_ENUM = SAEnum("queued", "ready", "failed", name="variant_status", create_type=False)
CHALLENGE_STATUS_ENUM = SAEnum("active", "completed", "paused", name="challenge_status", create_type=False)


class Profile(Base):
    __tablename__ = "profiles"

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True)
    display_name: Mapped[str] = mapped_column(String(120), default="")
    avatar_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    interface_language: Mapped[str] = mapped_column(String(20), default="en-IN")
    preferred_spoken_language: Mapped[str] = mapped_column(String(20), default="en-IN")
    is_developer: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class UserSettings(Base):
    __tablename__ = "user_settings"

    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    default_outgoing_language: Mapped[str] = mapped_column(String(20), default="en-IN")
    translation_style: Mapped[str] = mapped_column(String(20), default="natural")
    auto_translated_audio: Mapped[bool] = mapped_column(Boolean, default=True)
    default_voice: Mapped[str] = mapped_column(String(64), default="")
    playback_speed: Mapped[float] = mapped_column(Float, default=1.0)
    profile_visibility: Mapped[str] = mapped_column(String(20), default="circle")
    notify_new_messages: Mapped[bool] = mapped_column(Boolean, default=True)
    notify_challenge: Mapped[bool] = mapped_column(Boolean, default=True)
    quiet_hours_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    quiet_from: Mapped[str] = mapped_column(String(10), default="22:00")
    quiet_to: Mapped[str] = mapped_column(String(10), default="07:00")
    track_connection_activity: Mapped[bool] = mapped_column(Boolean, default=True)
    nudge_frequency: Mapped[str] = mapped_column(String(16), default="weekly")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class FamilyCircle(Base):
    __tablename__ = "family_circles"

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(120))
    created_by: Mapped[str] = mapped_column(ForeignKey("profiles.id"))
    avatar_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    default_language: Mapped[str | None] = mapped_column(String(20), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CircleAdminSettings(Base):
    __tablename__ = "circle_admin_settings"

    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"), primary_key=True)
    challenge_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    challenge_reminders: Mapped[bool] = mapped_column(Boolean, default=False)
    invite_expiry_days: Mapped[int] = mapped_column(Integer, default=7)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class FamilyMember(Base):
    __tablename__ = "family_members"
    __table_args__ = (UniqueConstraint("circle_id", "user_id", name="uq_circle_user"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(CIRCLE_ROLE_ENUM, default="member")  # owner | admin | member
    status: Mapped[str] = mapped_column(MEMBER_STATUS_ENUM, default="active")  # invited | active | removed
    relationship: Mapped[str | None] = mapped_column(String(64), nullable=True)
    generation_label: Mapped[str | None] = mapped_column(String(32), nullable=True)  # grandparent | parent | young_adult | child | other
    joined_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_active_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FamilyInvite(Base):
    __tablename__ = "family_invites"

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    # Never store the raw token; UI only sees it once at creation time (or a safe masked preview).
    token_hint: Mapped[str] = mapped_column(String(16), default="")
    created_by: Mapped[str] = mapped_column(ForeignKey("profiles.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    max_uses: Mapped[int] = mapped_column(Integer, default=5)
    uses_count: Mapped[int] = mapped_column(Integer, default=0)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Conversation(Base):
    __tablename__ = "conversations"

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(160))
    conversation_type: Mapped[str] = mapped_column(String(32), default="general")
    status: Mapped[str] = mapped_column(String(24), default="active")
    linked_quest_id: Mapped[str | None] = mapped_column(UUIDString, nullable=True)
    linked_activity_id: Mapped[str | None] = mapped_column(UUIDString, nullable=True)
    created_by: Mapped[str] = mapped_column(ForeignKey("profiles.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class ConversationMember(Base):
    __tablename__ = "conversation_members"

    conversation_id: Mapped[str] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    muted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Message(Base):
    __tablename__ = "messages"
    __table_args__ = (
        UniqueConstraint("conversation_id", "sender_id", "idempotency_key", name="uq_message_idempotency"),
        Index("idx_messages_conv_created", "conversation_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    conversation_id: Mapped[str] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"))
    sender_id: Mapped[str] = mapped_column(ForeignKey("profiles.id"), index=True)
    message_type: Mapped[str] = mapped_column(MESSAGE_TYPE_ENUM)  # voice | text | system
    text_body: Mapped[str | None] = mapped_column(Text, nullable=True)
    attachment_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    original_audio_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    duration_sec: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source_language: Mapped[str | None] = mapped_column(String(20), nullable=True)
    processing_status: Mapped[str] = mapped_column(PROCESSING_STATUS_ENUM, default="ready")
    failed_steps: Mapped[list[str]] = mapped_column(JSON_DOC, default=list)
    idempotency_key: Mapped[str | None] = mapped_column(String(128), nullable=True)
    reply_to_message_id: Mapped[str | None] = mapped_column(
        ForeignKey("messages.id", ondelete="SET NULL"), nullable=True, index=True
    )
    forwarded_from_message_id: Mapped[str | None] = mapped_column(
        ForeignKey("messages.id", ondelete="SET NULL"), nullable=True, index=True
    )
    chain_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    addressed_to_user_id: Mapped[str | None] = mapped_column(
        ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class MessageTranscript(Base):
    __tablename__ = "message_transcripts"

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    message_id: Mapped[str] = mapped_column(ForeignKey("messages.id", ondelete="CASCADE"), index=True)
    transcript_text: Mapped[str] = mapped_column(Text)
    language_code: Mapped[str] = mapped_column(String(20))
    transcript_kind: Mapped[str] = mapped_column(TRANSCRIPT_KIND_ENUM, default="raw")  # raw | dictated
    provider_model: Mapped[str] = mapped_column(String(80))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MessageTranslation(Base):
    __tablename__ = "message_translations"
    __table_args__ = (
        UniqueConstraint("message_id", "recipient_language", "style", name="uq_translation_lang_style"),
    )

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    message_id: Mapped[str] = mapped_column(ForeignKey("messages.id", ondelete="CASCADE"), index=True)
    recipient_language: Mapped[str] = mapped_column(String(20))
    translated_text: Mapped[str] = mapped_column(Text, default="")
    translation_model: Mapped[str] = mapped_column(String(80))
    style: Mapped[str] = mapped_column(String(20), default="natural")
    status: Mapped[str] = mapped_column(VARIANT_STATUS_ENUM, default="queued")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MessageAudioVariant(Base):
    __tablename__ = "message_audio_variants"
    __table_args__ = (
        UniqueConstraint("message_id", "recipient_language", "tts_model", name="uq_audio_lang_model"),
    )

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    message_id: Mapped[str] = mapped_column(ForeignKey("messages.id", ondelete="CASCADE"), index=True)
    recipient_language: Mapped[str] = mapped_column(String(20))
    audio_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    audio_duration_sec: Mapped[int | None] = mapped_column(Integer, nullable=True)
    tts_model: Mapped[str] = mapped_column(String(80))
    status: Mapped[str] = mapped_column(VARIANT_STATUS_ENUM, default="queued")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MessageReaction(Base):
    __tablename__ = "message_reactions"
    __table_args__ = (UniqueConstraint("message_id", "user_id", "reaction", name="uq_reaction"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    message_id: Mapped[str] = mapped_column(ForeignKey("messages.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"))
    reaction: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class DailyPrompt(Base):
    __tablename__ = "daily_prompts"

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str | None] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"), nullable=True)
    prompt_text: Mapped[str] = mapped_column(Text)
    language_code: Mapped[str] = mapped_column(String(20), default="en-IN")
    theme: Mapped[str] = mapped_column(String(64), default="warmth")
    created_by_model: Mapped[str] = mapped_column(String(80), default="curated")
    active_date: Mapped[date] = mapped_column(Date, default=date.today)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ChallengeEnrolment(Base):
    __tablename__ = "challenge_enrolments"

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"), index=True)
    challenge_key: Mapped[str] = mapped_column(String(64), default="reconnect-7d")
    starts_on: Mapped[date] = mapped_column(Date, default=date.today)
    status: Mapped[str] = mapped_column(CHALLENGE_STATUS_ENUM, default="active")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ChallengeCompletion(Base):
    __tablename__ = "challenge_completions"
    __table_args__ = (UniqueConstraint("enrolment_id", "user_id", "day_number", name="uq_challenge_day"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    enrolment_id: Mapped[str] = mapped_column(ForeignKey("challenge_enrolments.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"))
    day_number: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(20), default="completed")  # completed | skipped
    evidence_message_id: Mapped[str | None] = mapped_column(
        ForeignKey("messages.id", ondelete="SET NULL"), nullable=True
    )
    linked_conversation_id: Mapped[str | None] = mapped_column(
        ForeignKey("conversations.id", ondelete="SET NULL"), nullable=True
    )
    completed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FamilyDocument(Base):
    __tablename__ = "family_documents"

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"), index=True)
    uploaded_by: Mapped[str] = mapped_column(ForeignKey("profiles.id"))
    name: Mapped[str] = mapped_column(String(255))
    category: Mapped[str] = mapped_column(String(20), default="document")
    file_type: Mapped[str] = mapped_column(String(20))
    storage_path: Mapped[str] = mapped_column(String(512))
    document_type: Mapped[str] = mapped_column(String(40), default="general")
    parse_status: Mapped[str] = mapped_column(String(20), default="processing")
    parsed_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    extracted_json: Mapped[dict | None] = mapped_column(JSON_DOC, nullable=True)
    reviewed: Mapped[bool] = mapped_column(Boolean, default=False)
    visibility: Mapped[str] = mapped_column(String(20), default="circle")  # private | selected | circle
    extraction_status: Mapped[str] = mapped_column(String(20), default="pending")
    page_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AiJobRun(Base):
    __tablename__ = "ai_job_runs"

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True)
    circle_id: Mapped[str | None] = mapped_column(
        ForeignKey("family_circles.id", ondelete="SET NULL"), nullable=True, index=True
    )
    job_type: Mapped[str] = mapped_column(String(64))
    provider: Mapped[str] = mapped_column(String(40), default="sarvam")
    model_id: Mapped[str] = mapped_column(String(80))
    status: Mapped[str] = mapped_column(String(30))
    input_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    output_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    latency_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    estimated_credits: Mapped[float] = mapped_column(Float, default=0.0)
    error_code: Mapped[str | None] = mapped_column(String(80), nullable=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ConsentRecord(Base):
    __tablename__ = "consent_records"

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    consent_type: Mapped[str] = mapped_column(String(40))
    scope: Mapped[dict] = mapped_column(JSON_DOC, default=dict)
    granted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class WhatsAppLink(Base):
    __tablename__ = "whatsapp_links"

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), unique=True)
    phone_e164: Mapped[str] = mapped_column(String(24), unique=True)
    default_circle_id: Mapped[str | None] = mapped_column(
        ForeignKey("family_circles.id", ondelete="SET NULL"), nullable=True, index=True
    )
    default_conversation_id: Mapped[str | None] = mapped_column(
        ForeignKey("conversations.id", ondelete="SET NULL"), nullable=True, index=True
    )
    preferred_language: Mapped[str] = mapped_column(String(20), default="en-IN")
    verified: Mapped[bool] = mapped_column(Boolean, default=False)
    verification_code_hash: Mapped[str | None] = mapped_column(String(128), nullable=True)
    verification_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    notifications_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    send_voice_replies: Mapped[bool] = mapped_column(Boolean, default=True)
    opted_out_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class WhatsAppEvent(Base):
    __tablename__ = "whatsapp_events"

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    wa_message_id: Mapped[str] = mapped_column(String(128), unique=True)
    direction: Mapped[str] = mapped_column(String(16))  # inbound | outbound
    user_id: Mapped[str | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(40))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class UserVerifiedPhone(Base):
    """Verified calling phone number for a user — kept strictly separate from unverified profile metadata."""

    __tablename__ = "user_verified_phones"

    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    phone_e164: Mapped[str] = mapped_column(String(24))
    verified: Mapped[bool] = mapped_column(Boolean, default=False)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    verification_code_hash: Mapped[str | None] = mapped_column(String(128), nullable=True)
    verification_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    verification_source: Mapped[str] = mapped_column(String(32), default="otp")  # otp | whatsapp_sync
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class FamilyMemberCallSettings(Base):
    """Calling phone, local calling hours, DNC opt-out and retention consent per family_members record."""

    __tablename__ = "family_member_call_settings"

    family_member_id: Mapped[str] = mapped_column(
        ForeignKey("family_members.id", ondelete="CASCADE"), primary_key=True
    )
    phone_e164: Mapped[str | None] = mapped_column(String(24), nullable=True)
    phone_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Kolkata")
    calling_hours_start: Mapped[str] = mapped_column(String(5), default="09:00")
    calling_hours_end: Mapped[str] = mapped_column(String(5), default="20:00")
    do_not_call: Mapped[bool] = mapped_column(Boolean, default=False)
    allow_transcript_retention: Mapped[bool] = mapped_column(Boolean, default=False)
    allow_recording: Mapped[bool] = mapped_column(Boolean, default=False)
    recipient_consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class VoiceCall(Base):
    """Sarvam Voice Agents (Samvaad) outbound family call record."""

    __tablename__ = "voice_calls"
    __table_args__ = (
        Index("idx_voice_calls_circle_created", "circle_id", "created_at"),
        Index("idx_voice_calls_user_created", "user_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"))
    conversation_id: Mapped[str | None] = mapped_column(
        ForeignKey("conversations.id", ondelete="SET NULL"), nullable=True, index=True
    )
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"))
    family_member_id: Mapped[str | None] = mapped_column(
        ForeignKey("family_members.id", ondelete="SET NULL"), nullable=True, index=True
    )
    recipient_display_name: Mapped[str] = mapped_column(String(120), default="Family member")
    call_mode: Mapped[str] = mapped_column(String(24))  # connect_me | ai_checkin
    sarvam_attempt_id: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)
    sarvam_interaction_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    agent_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    agent_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    preferred_language: Mapped[str] = mapped_column(String(20), default="en-IN")
    call_purpose: Mapped[str] = mapped_column(String(120), default="General conversation")
    initial_context: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="preparing")
    transfer_status: Mapped[str] = mapped_column(String(32), default="not_applicable")
    duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    transcript_json: Mapped[list[dict] | None] = mapped_column(JSON_DOC, nullable=True)
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    failure_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    retention_consent: Mapped[bool] = mapped_column(Boolean, default=False)
    consent_confirmed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    webhook_last_event_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    initiated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class VoiceCallWebhookEvent(Base):
    """Idempotent audit log for Sarvam Instant Outbound webhook deliveries."""

    __tablename__ = "voice_call_webhook_events"

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    attempt_id: Mapped[str] = mapped_column(String(128), index=True)
    event_hash: Mapped[str] = mapped_column(String(128), unique=True)
    status: Mapped[str] = mapped_column(String(32))
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ---------------------------------------------------------------------------
# BaatLoop v3.0: Family Quests & Three Generations
# ---------------------------------------------------------------------------
class FamilyQuest(Base):
    __tablename__ = "family_quests"
    __table_args__ = (Index("idx_family_quests_circle_created", "circle_id", "created_at"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[str] = mapped_column(String(40))
    instructions: Mapped[list[str]] = mapped_column(JSON_DOC, default=list)
    difficulty: Mapped[str] = mapped_column(String(20), default="easy")
    quest_type: Mapped[str] = mapped_column(String(20), default="daily")
    status: Mapped[str] = mapped_column(String(20), default="active")
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    points_reward: Mapped[int] = mapped_column(Integer, default=20)
    ai_generated: Mapped[bool] = mapped_column(Boolean, default=False)
    created_by_model: Mapped[str | None] = mapped_column(String(80), nullable=True)
    source_conversation_id: Mapped[str | None] = mapped_column(
        ForeignKey("conversations.id", ondelete="SET NULL"), nullable=True
    )
    source_activity_id: Mapped[str | None] = mapped_column(UUIDString, nullable=True)
    source_memory_ids: Mapped[list[str]] = mapped_column(JSON_DOC, default=list)
    challenge_kind: Mapped[str] = mapped_column(String(24), default="quest")  # quest | call_challenge
    verification_source: Mapped[str] = mapped_column(String(24), default="self_reported")
    objective_type: Mapped[str] = mapped_column(String(24), default="custom")
    linked_room_id: Mapped[str | None] = mapped_column(UUIDString, nullable=True)
    created_by: Mapped[str | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class QuestParticipant(Base):
    __tablename__ = "quest_participants"
    __table_args__ = (UniqueConstraint("quest_id", "user_id", name="uq_quest_participant"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    quest_id: Mapped[str] = mapped_column(ForeignKey("family_quests.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    participation_status: Mapped[str] = mapped_column(String(20), default="joined")
    completion_status: Mapped[str] = mapped_column(String(20), default="pending")
    points_earned: Mapped[int] = mapped_column(Integer, default=0)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class QuestResponse(Base):
    __tablename__ = "quest_responses"
    __table_args__ = (Index("idx_quest_responses_quest_created", "quest_id", "created_at"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    quest_id: Mapped[str] = mapped_column(ForeignKey("family_quests.id", ondelete="CASCADE"))
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    text_response: Mapped[str | None] = mapped_column(Text, nullable=True)
    audio_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    duration_sec: Mapped[int | None] = mapped_column(Integer, nullable=True)
    transcript: Mapped[str | None] = mapped_column(Text, nullable=True)
    language_code: Mapped[str] = mapped_column(String(20), default="en-IN")
    linked_conversation_id: Mapped[str | None] = mapped_column(
        ForeignKey("conversations.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ThreeGenerationsActivity(Base):
    __tablename__ = "three_generations_activities"
    __table_args__ = (Index("idx_three_gen_circle_created", "circle_id", "created_at"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"))
    question: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(String(40), default="happiness_and_life")
    status: Mapped[str] = mapped_column(String(20), default="collecting")
    allow_partial_comparison: Mapped[bool] = mapped_column(Boolean, default=True)
    source_conversation_id: Mapped[str | None] = mapped_column(
        ForeignKey("conversations.id", ondelete="SET NULL"), nullable=True
    )
    created_by: Mapped[str | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class GenerationParticipant(Base):
    __tablename__ = "generation_participants"
    __table_args__ = (UniqueConstraint("activity_id", "user_id", name="uq_gen_participant"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    activity_id: Mapped[str] = mapped_column(
        ForeignKey("three_generations_activities.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    response_status: Mapped[str] = mapped_column(String(20), default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class GenerationResponse(Base):
    __tablename__ = "generation_responses"
    __table_args__ = (UniqueConstraint("activity_id", "user_id", name="uq_gen_response"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    activity_id: Mapped[str] = mapped_column(
        ForeignKey("three_generations_activities.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    response_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    audio_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    duration_sec: Mapped[int | None] = mapped_column(Integer, nullable=True)
    transcript: Mapped[str | None] = mapped_column(Text, nullable=True)
    original_language: Mapped[str] = mapped_column(String(20), default="en-IN")
    translations_json: Mapped[dict] = mapped_column(JSON_DOC, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PerspectiveComparison(Base):
    __tablename__ = "perspective_comparisons"

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    activity_id: Mapped[str] = mapped_column(
        ForeignKey("three_generations_activities.id", ondelete="CASCADE"), unique=True
    )
    shared_themes: Mapped[list[str]] = mapped_column(JSON_DOC, default=list)
    differences: Mapped[list[str]] = mapped_column(JSON_DOC, default=list)
    highlights: Mapped[list[str]] = mapped_column(JSON_DOC, default=list)
    summary: Mapped[str] = mapped_column(Text, default="")
    suggested_followup_question: Mapped[str | None] = mapped_column(Text, nullable=True)
    model_id: Mapped[str] = mapped_column(String(80), default="sarvam-105b")
    generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FamilyRoundtable(Base):
    __tablename__ = "family_roundtables"

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    activity_id: Mapped[str] = mapped_column(
        ForeignKey("three_generations_activities.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(200))
    script: Mapped[str] = mapped_column(Text)
    narration_audio_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    narration_language: Mapped[str] = mapped_column(String(20), default="en-IN")
    narration_duration_sec: Mapped[int | None] = mapped_column(Integer, nullable=True)
    tts_model: Mapped[str | None] = mapped_column(String(80), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="ready")
    next_quest_suggestion: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ---------------------------------------------------------------------------
# BaatLoop v4.0: Family Memory Engine, RAG Chunks & Ask BaatLoop Chat
# ---------------------------------------------------------------------------
class MemorySource(Base):
    __tablename__ = "memory_sources"
    __table_args__ = (Index("idx_memory_sources_circle", "circle_id", "created_at"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"))
    source_type: Mapped[str] = mapped_column(String(32))  # voice|text|document|conversation|three_generations|quest|manual
    source_ref_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    contributor_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(240))
    original_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    original_language: Mapped[str] = mapped_column(String(20), default="en-IN")
    original_audio_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    source_metadata: Mapped[dict] = mapped_column(JSON_DOC, default=dict)
    processing_status: Mapped[str] = mapped_column(String(20), default="ready")
    visibility: Mapped[str] = mapped_column(String(20), default="circle")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FamilyMemory(Base):
    __tablename__ = "family_memories"
    __table_args__ = (
        Index("idx_family_memories_circle_status", "circle_id", "approval_status", "is_active", "created_at"),
    )

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"))
    source_id: Mapped[str | None] = mapped_column(
        ForeignKey("memory_sources.id", ondelete="SET NULL"), nullable=True, index=True
    )
    title: Mapped[str] = mapped_column(String(240))
    content: Mapped[str] = mapped_column(Text)
    facts_json: Mapped[list[dict]] = mapped_column(JSON_DOC, default=list)
    memory_type: Mapped[str] = mapped_column(String(20), default="semantic")  # episodic|semantic|procedural
    category: Mapped[str] = mapped_column(String(32), default="story")  # recipe|tradition|story|event|person|fact|document|other
    contributor_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    original_language: Mapped[str] = mapped_column(String(20), default="en-IN")
    visibility: Mapped[str] = mapped_column(String(20), default="circle")  # private|selected|circle
    approval_status: Mapped[str] = mapped_column(String(20), default="pending")  # pending|approved|rejected
    confidence: Mapped[float] = mapped_column(Float, default=0.8)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    is_outdated: Mapped[bool] = mapped_column(Boolean, default=False)
    revision_number: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class MemoryPermission(Base):
    __tablename__ = "memory_permissions"
    __table_args__ = (UniqueConstraint("memory_id", "user_id", name="uq_memory_permission"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    memory_id: Mapped[str] = mapped_column(ForeignKey("family_memories.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    access_level: Mapped[str] = mapped_column(String(16), default="view")  # view|edit
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MemoryRevision(Base):
    __tablename__ = "memory_revisions"
    __table_args__ = (Index("idx_memory_revisions_memory", "memory_id", "revision_number"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    memory_id: Mapped[str] = mapped_column(ForeignKey("family_memories.id", ondelete="CASCADE"))
    revision_number: Mapped[int] = mapped_column(Integer)
    previous_title: Mapped[str] = mapped_column(String(240))
    new_title: Mapped[str] = mapped_column(String(240))
    previous_content: Mapped[str] = mapped_column(Text)
    new_content: Mapped[str] = mapped_column(Text)
    modified_by: Mapped[str | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MemoryChunk(Base):
    __tablename__ = "memory_chunks"
    __table_args__ = (Index("idx_memory_chunks_circle_active", "circle_id", "is_active"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"))
    memory_id: Mapped[str | None] = mapped_column(
        ForeignKey("family_memories.id", ondelete="CASCADE"), nullable=True, index=True
    )
    document_id: Mapped[str | None] = mapped_column(
        ForeignKey("family_documents.id", ondelete="CASCADE"), nullable=True, index=True
    )
    source_id: Mapped[str | None] = mapped_column(
        ForeignKey("memory_sources.id", ondelete="SET NULL"), nullable=True, index=True
    )
    chunk_text: Mapped[str] = mapped_column(Text)
    canonical_search_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Stored as JSON float list on SQLite (tests); Postgres uses native extensions.vector(768) via raw CAST.
    embedding: Mapped[list[float] | None] = mapped_column(JSON_DOC, nullable=True)
    metadata_json: Mapped[dict] = mapped_column(JSON_DOC, default=dict)
    chunk_index: Mapped[int] = mapped_column(Integer, default=0)
    page_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    timestamp_start: Mapped[float | None] = mapped_column(Float, nullable=True)
    timestamp_end: Mapped[float | None] = mapped_column(Float, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ChatSession(Base):
    __tablename__ = "chat_sessions"
    __table_args__ = (Index("idx_chat_sessions_user_updated", "user_id", "updated_at"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"))
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200), default="New conversation")
    selected_language: Mapped[str] = mapped_column(String(20), default="en-IN")
    document_id: Mapped[str | None] = mapped_column(
        ForeignKey("family_documents.id", ondelete="SET NULL"), nullable=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class ChatMessage(Base):
    __tablename__ = "chat_messages"
    __table_args__ = (Index("idx_chat_messages_session_created", "session_id", "created_at"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    session_id: Mapped[str] = mapped_column(ForeignKey("chat_sessions.id", ondelete="CASCADE"))
    role: Mapped[str] = mapped_column(String(16))  # user | assistant
    content: Mapped[str] = mapped_column(Text)
    audio_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    response_metadata: Mapped[dict] = mapped_column(JSON_DOC, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ---------------------------------------------------------------------------
# BaatLoop v5.0: Nudges, WebRTC LiveKit Calling, Ask Grandma & Connection Score
# ---------------------------------------------------------------------------
class ConversationNudge(Base):
    __tablename__ = "conversation_nudges"
    __table_args__ = (Index("idx_nudges_circle_user", "circle_id", "user_id", "status", "created_at"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"))
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"))
    target_member_id: Mapped[str | None] = mapped_column(
        ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True, index=True
    )
    related_memory_id: Mapped[str | None] = mapped_column(
        ForeignKey("family_memories.id", ondelete="SET NULL"), nullable=True, index=True
    )
    title: Mapped[str] = mapped_column(String(200))
    reason: Mapped[str] = mapped_column(Text, default="")
    suggested_question: Mapped[str] = mapped_column(Text)
    nudge_type: Mapped[str] = mapped_column(String(32), default="memory_followup")
    status: Mapped[str] = mapped_column(String(20), default="active")
    snoozed_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    source_fingerprint: Mapped[str | None] = mapped_column(String(128), nullable=True)
    ai_generated: Mapped[bool] = mapped_column(Boolean, default=True)
    model_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class CallRoom(Base):
    __tablename__ = "call_rooms"
    __table_args__ = (Index("idx_call_rooms_circle_created", "circle_id", "created_at"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"))
    created_by: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    conversation_id: Mapped[str | None] = mapped_column(
        ForeignKey("conversations.id", ondelete="SET NULL"), nullable=True, index=True
    )
    title: Mapped[str] = mapped_column(String(180), default="Family call")
    call_type: Mapped[str] = mapped_column(String(16), default="audio")  # audio | video | group
    livekit_room_name: Mapped[str] = mapped_column(String(128), unique=True)
    status: Mapped[str] = mapped_column(String(20), default="ringing")
    scheduled_for: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    duration_seconds: Mapped[int] = mapped_column(Integer, default=0)
    recording_consent_all: Mapped[bool] = mapped_column(Boolean, default=False)
    ai_companion_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class CallParticipant(Base):
    __tablename__ = "call_participants"
    __table_args__ = (UniqueConstraint("room_id", "user_id", name="uq_call_room_user"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    room_id: Mapped[str] = mapped_column(ForeignKey("call_rooms.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    invite_status: Mapped[str] = mapped_column(String(20), default="invited")
    joined_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    left_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CallEvent(Base):
    __tablename__ = "call_events"
    __table_args__ = (Index("idx_call_events_room", "room_id", "created_at"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    room_id: Mapped[str] = mapped_column(ForeignKey("call_rooms.id", ondelete="CASCADE"))
    actor_id: Mapped[str | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True, index=True)
    event_type: Mapped[str] = mapped_column(String(40))
    payload_json: Mapped[dict] = mapped_column(JSON_DOC, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class WeeklyLearningActivity(Base):
    __tablename__ = "weekly_learning_activities"
    __table_args__ = (Index("idx_learning_circle_week", "circle_id", "week_key", "created_at"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"))
    created_by: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    target_member_id: Mapped[str | None] = mapped_column(
        ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True, index=True
    )
    related_memory_id: Mapped[str | None] = mapped_column(
        ForeignKey("family_memories.id", ondelete="SET NULL"), nullable=True, index=True
    )
    week_key: Mapped[str] = mapped_column(String(16))
    category: Mapped[str] = mapped_column(String(32), default="family_history")
    question: Mapped[str] = mapped_column(Text)
    reason: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="active")
    answer_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    answer_audio_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    answer_transcript: Mapped[str | None] = mapped_column(Text, nullable=True)
    saved_memory_id: Mapped[str | None] = mapped_column(
        ForeignKey("family_memories.id", ondelete="SET NULL"), nullable=True, index=True
    )
    shared_with_circle: Mapped[bool] = mapped_column(Boolean, default=True)
    ai_generated: Mapped[bool] = mapped_column(Boolean, default=True)
    model_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ConnectionActivityEvent(Base):
    __tablename__ = "connection_activity_events"
    __table_args__ = (Index("idx_conn_events_circle_week", "circle_id", "week_key", "created_at"),)

    id: Mapped[str] = mapped_column(UUIDString, primary_key=True, default=new_id)
    circle_id: Mapped[str] = mapped_column(ForeignKey("family_circles.id", ondelete="CASCADE"))
    user_id: Mapped[str] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    event_type: Mapped[str] = mapped_column(String(32))
    ref_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    verification: Mapped[str] = mapped_column(String(20), default="verified")
    week_key: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

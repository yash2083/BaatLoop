from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel


def _clean_no_control(v: str, *, field_label: str, min_len: int = 1) -> str:
    cleaned = v.strip()
    if any(ord(ch) < 32 and ch not in ("\n", "\r", "\t") for ch in cleaned):
        raise ValueError(f"{field_label} contains invalid characters.")
    if len(cleaned) < min_len:
        raise ValueError(f"{field_label} must be at least {min_len} characters.")
    return cleaned


class CamelModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        from_attributes=True,
    )


CircleRole = Literal["owner", "admin", "member"]
MessageProcessingStatus = Literal[
    "queued", "transcribing", "translating", "generating_audio", "ready", "partial", "failed"
]
FailedStep = Literal["transcript", "translation", "audio"]
ModelType = Literal["chat", "decision", "embedding"]


class ProfileOut(CamelModel):
    id: str
    display_name: str
    avatar_url: str | None = None
    interface_language: str
    preferred_spoken_language: str


class ProfilePatch(CamelModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=120)
    avatar_url: str | None = None
    interface_language: str | None = Field(default=None, max_length=20)
    preferred_spoken_language: str | None = Field(default=None, max_length=20)


class FamilyCircleOut(CamelModel):
    id: str
    name: str
    avatar_url: str | None = None
    member_count: int
    role: CircleRole


class CircleCreateIn(CamelModel):
    name: str = Field(min_length=2, max_length=120)

    @field_validator("name")
    @classmethod
    def check_name(cls, v: str) -> str:
        return _clean_no_control(v, field_label="Family name", min_len=2)


class CircleRenameIn(CamelModel):
    name: str = Field(min_length=2, max_length=120)

    @field_validator("name")
    @classmethod
    def check_name(cls, v: str) -> str:
        return _clean_no_control(v, field_label="Family name", min_len=2)


class FamilyMemberCallSettingsOut(CamelModel):
    has_phone: bool = False
    phone_masked: str | None = None
    phone_verified: bool = False
    timezone: str = "Asia/Kolkata"
    calling_hours_start: str = "09:00"
    calling_hours_end: str = "20:00"
    do_not_call: bool = False
    allow_transcript_retention: bool = False
    allow_recording: bool = False


class FamilyMemberCallSettingsPatch(CamelModel):
    phone: str | None = Field(default=None, max_length=32)
    timezone: str | None = Field(default=None, max_length=64)
    calling_hours_start: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    calling_hours_end: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    do_not_call: bool | None = None
    allow_transcript_retention: bool | None = None
    allow_recording: bool | None = None


class FamilyMemberProfilePatch(CamelModel):
    relationship: str | None = Field(default=None, max_length=64)
    generation_label: Literal["grandparent", "parent", "young_adult", "child", "other"] | None = None


class FamilyMemberOut(CamelModel):
    id: str
    member_record_id: str | None = None
    display_name: str
    avatar_url: str | None = None
    relationship: str | None = None
    generation_label: str | None = None
    preferred_language: str
    role: CircleRole
    last_active_at: str
    is_you: bool
    call_settings: FamilyMemberCallSettingsOut | None = None


class MemberRolePatch(CamelModel):
    role: CircleRole


class CircleAdminSettingsOut(CamelModel):
    challenge_enabled: bool
    challenge_reminders: bool
    invite_expiry_days: int = Field(ge=1, le=90)


class CircleAdminSettingsPatch(CamelModel):
    challenge_enabled: bool | None = None
    challenge_reminders: bool | None = None
    invite_expiry_days: int | None = Field(default=None, ge=1, le=90)


class InviteOut(CamelModel):
    id: str
    token: str
    created_at: str
    expires_at: str
    max_uses: int
    uses: int
    status: Literal["active", "revoked", "expired"]


class InvitePreviewOut(CamelModel):
    circle_name: str
    invited_by: str
    member_names: list[str]
    valid: bool


class SenderOut(CamelModel):
    id: str
    display_name: str
    avatar_url: str | None = None


class MessageTranslationOut(CamelModel):
    id: str
    language_code: str
    language_label: str
    translated_text: str
    style: str = "natural"
    status: Literal["queued", "ready", "failed"]
    audio_url: str | None = None
    audio_duration_sec: int | None = None


class ReactionOut(CamelModel):
    emoji: str
    count: int
    reacted_by_me: bool


class ReactionIn(CamelModel):
    reaction: str = Field(min_length=1, max_length=16)


class ConversationMessageOut(CamelModel):
    id: str
    conversation_id: str
    sender: SenderOut
    type: Literal["voice", "text", "system"]
    text_body: str | None = None
    attachment_name: str | None = None
    original_audio_url: str | None = None
    duration_sec: int | None = None
    original_transcript: str | None = None
    source_language: str | None = None
    translations: list[MessageTranslationOut] = Field(default_factory=list)
    reactions: list[ReactionOut] = Field(default_factory=list)
    processing_status: MessageProcessingStatus
    failed_steps: list[FailedStep] = Field(default_factory=list)
    reply_to_message_id: str | None = None
    forwarded_from_message_id: str | None = None
    chain_note: str | None = None
    created_at: str


class LastMessageOut(CamelModel):
    sender_name: str
    snippet: str
    type: Literal["voice", "text"]
    created_at: str


class ConversationOut(CamelModel):
    id: str
    circle_id: str
    title: str
    conversation_type: str = "general"
    status: str = "active"
    linked_quest_id: str | None = None
    linked_activity_id: str | None = None
    member_ids: list[str]
    languages: list[str] = Field(default_factory=list)
    last_message: LastMessageOut | None = None
    unread_count: int = 0
    unanswered: bool = False


class ConversationCreateIn(CamelModel):
    title: str = Field(min_length=1, max_length=160)
    conversation_type: Literal["general", "relay", "quest", "three_generations"] = "relay"
    initial_prompt: str | None = Field(default=None, max_length=500)


class TextMessageCreateIn(CamelModel):
    text: str = Field(min_length=1, max_length=4000)
    attachment_name: str | None = Field(default=None, max_length=255)
    reply_to_message_id: str | None = Field(default=None, max_length=128)

    @field_validator("text")
    @classmethod
    def check_text(cls, v: str) -> str:
        return _clean_no_control(v, field_label="Message", min_len=1)


class TranslateRequestIn(CamelModel):
    target_language: str = Field(min_length=2, max_length=20)
    style: Literal["natural", "literal", "codemix"] = "natural"


class AudioVariantRequestIn(CamelModel):
    target_language: str = Field(min_length=2, max_length=20)


class DailyPromptOut(CamelModel):
    id: str
    question: str


class ChallengeDayOut(CamelModel):
    day: int
    title: str
    example: str
    status: Literal["completed", "skipped", "today", "upcoming"]
    linked_conversation_id: str | None = None


class ChallengeOut(CamelModel):
    enrolment_id: str
    circle_id: str
    status: Literal["active", "paused", "completed"]
    days: list[ChallengeDayOut]
    circle_moments: int
    participant_names: list[str]


class ChallengeCompleteIn(CamelModel):
    day: int = Field(ge=1, le=7)
    conversation_id: str | None = None
    evidence_message_id: str | None = None


class ChallengeSkipIn(CamelModel):
    day: int = Field(ge=1, le=7)


class ChallengePatchIn(CamelModel):
    paused: bool


class ChallengeRestartIn(CamelModel):
    circle_id: str | None = None
    enrolment_id: str | None = None


class ExtractedFieldsOut(CamelModel):
    event_name: str = ""
    date: str = ""
    time: str = ""
    location: str = ""


class FamilyDocumentOut(CamelModel):
    id: str
    circle_id: str
    name: str
    category: Literal["document", "media", "moment"]
    file_type: Literal["pdf", "image", "audio", "video", "text"]
    uploaded_by: str
    created_at: str
    status: Literal["processing", "ready", "failed"]
    parsed_text: str | None = None
    extracted: ExtractedFieldsOut | None = None
    reviewed: bool
    visibility: Literal["private", "selected", "circle"] = "circle"
    extraction_status: str = "pending"
    page_count: int | None = None
    summary: str | None = None
    download_url: str | None = None


class DocumentStatusOut(CamelModel):
    id: str
    status: Literal["processing", "ready", "failed"]
    extraction_status: str
    page_count: int | None = None
    chunk_count: int = 0


class DocumentChatIn(CamelModel):
    question: str = Field(min_length=2, max_length=2000)
    language_code: str = Field(default="en-IN", max_length=20)
    speak_reply: bool = False


class UserSettingsOut(CamelModel):
    default_outgoing_language: str
    translation_style: Literal["natural", "literal"]
    auto_translated_audio: bool
    default_voice: str
    playback_speed: float
    profile_visibility: Literal["circle", "admins"]
    notify_new_messages: bool
    notify_challenge: bool
    quiet_hours_enabled: bool
    quiet_from: str
    quiet_to: str
    track_connection_activity: bool = True
    nudge_frequency: Literal["daily", "weekly", "off"] = "weekly"


class UserSettingsPatch(CamelModel):
    default_outgoing_language: str | None = None
    translation_style: Literal["natural", "literal"] | None = None
    auto_translated_audio: bool | None = None
    default_voice: str | None = None
    playback_speed: float | None = Field(default=None, ge=0.5, le=2.0)
    profile_visibility: Literal["circle", "admins"] | None = None
    notify_new_messages: bool | None = None
    notify_challenge: bool | None = None
    quiet_hours_enabled: bool | None = None
    quiet_from: str | None = None
    quiet_to: str | None = None
    track_connection_activity: bool | None = None
    nudge_frequency: Literal["daily", "weekly", "off"] | None = None


class NotificationOut(CamelModel):
    id: str
    title: str
    body: str
    created_at: str
    conversation_id: str | None = None


class ModelInfoOut(CamelModel):
    id: str
    name: str
    family: str
    type: ModelType
    access: Literal["enabled", "not_enabled"]
    provider_status: Literal["operational", "degraded"]


class ModelEvalRequestIn(CamelModel):
    model_id: str
    test_case_id: str
    input: str = Field(min_length=1, max_length=4000)


class ModelRunResultOut(CamelModel):
    model_id: str
    latency_ms: int
    input_tokens: int
    output_tokens: int
    output: str


class ConsentIn(CamelModel):
    consent_type: Literal["voice_agent_calls", "voice_clone", "content_processing"]
    granted: bool
    scope: dict[str, object] = Field(default_factory=dict)


class VoiceAgentScheduleIn(CamelModel):
    scheduled_for: str
    language_code: str = "en-IN"
    prompt_note: str = "How are you doing this week?"


class DictateOut(CamelModel):
    raw_transcript: str
    polished_text: str
    language_code: str
    model_id: str


CallMode = Literal["connect_me", "ai_checkin"]
VoiceCallStatus = Literal[
    "preparing",
    "submitted",
    "calling",
    "connected",
    "transferring",
    "transferred",
    "completed",
    "no_answer",
    "busy",
    "failed",
    "cancelled",
    "transfer_unsuccessful",
]
TransferStatus = Literal[
    "not_applicable",
    "not_attempted",
    "pending_verification",
    "succeeded",
    "declined",
    "failed",
    "unverified",
]


class VoiceCallCapabilitiesOut(CamelModel):
    configured: bool
    live_calls_enabled: bool
    telephony_provider: str
    transfer_supported: bool
    transfer_block_reason: str | None = None
    missing_config: list[str] = Field(default_factory=list)
    max_duration_seconds: int
    calls_per_hour_limit: int
    webhook_configured: bool
    pricing_note: str


class CallerPhoneOut(CamelModel):
    linked: bool
    phone_masked: str | None = None
    verified: bool = False
    verification_source: str | None = None
    whatsapp_verified_available: bool = False
    whatsapp_phone_masked: str | None = None
    dev_verification_code: str | None = None


class CallerPhoneRegisterIn(CamelModel):
    phone: str = Field(min_length=8, max_length=32)


class CallerPhoneVerifyIn(CamelModel):
    code: str | None = Field(default=None, min_length=4, max_length=12)
    use_whatsapp: bool = False


class VoiceCallCreateIn(CamelModel):
    family_member_id: str = Field(min_length=1, max_length=128)
    call_mode: CallMode = "connect_me"
    preferred_language: str = Field(min_length=2, max_length=20)
    call_purpose: str = Field(min_length=2, max_length=120)
    initial_context: str | None = Field(default=None, max_length=500)
    conversation_id: str | None = Field(default=None, max_length=128)
    confirm_authorized: bool
    confirm_transfer_phone: bool = False
    allow_transcript_retention: bool = False


class TranscriptTurnOut(CamelModel):
    role: str
    text: str


class VoiceCallOut(CamelModel):
    id: str
    circle_id: str
    conversation_id: str | None = None
    family_member_id: str | None = None
    recipient_name: str
    recipient_phone_masked: str | None = None
    caller_phone_masked: str | None = None
    call_mode: CallMode
    sarvam_attempt_id: str | None = None
    sarvam_interaction_id: str | None = None
    agent_id: str | None = None
    agent_version: int | None = None
    preferred_language: str
    call_purpose: str
    initial_context: str | None = None
    status: VoiceCallStatus
    transfer_status: TransferStatus
    duration_seconds: int | None = None
    transcript_available: bool = False
    transcript: list[TranscriptTurnOut] | None = None
    summary: str | None = None
    failure_reason: str | None = None
    retention_consent: bool = False
    initiated_at: str
    completed_at: str | None = None
    created_at: str


# ---------------------------------------------------------------------------
# BaatLoop v3.0: Relay Follow-ups, Family Quests, Three Generations
# ---------------------------------------------------------------------------
class FollowUpSuggestionOut(CamelModel):
    suggestions: list[str]
    best_pick: str
    model_id: str
    ranked_by: str


class PassSuggestionOut(CamelModel):
    suggested_member_id: str | None = None
    suggested_member_name: str | None = None
    relationship: str | None = None
    reason: str
    suggested_message: str | None = None
    model_id: str


class AddParticipantIn(CamelModel):
    user_id: str = Field(min_length=1, max_length=128)
    note: str | None = Field(default=None, max_length=500)


QuestCategory = Literal[
    "childhood_stories",
    "family_traditions",
    "daily_connection",
    "generational_learning",
    "family_trivia",
    "creativity_activities",
]
QuestType = Literal["daily", "weekly", "group", "individual"]
QuestDifficulty = Literal["easy", "medium", "deep"]


class QuestCreateIn(CamelModel):
    title: str = Field(min_length=2, max_length=200)
    description: str = Field(default="", max_length=800)
    category: QuestCategory = "daily_connection"
    instructions: list[str] = Field(default_factory=list)
    difficulty: QuestDifficulty = "easy"
    quest_type: QuestType = "daily"
    due_date: str | None = None
    points_reward: int | None = Field(default=None, ge=5, le=200)
    challenge_kind: str = "quest"
    objective_type: str | None = None

    @field_validator("title")
    @classmethod
    def check_title(cls, v: str) -> str:
        return _clean_no_control(v, field_label="Quest title", min_len=2)


class QuestGenerateIn(CamelModel):
    quest_type: QuestType = "daily"
    category: QuestCategory | None = None
    difficulty: QuestDifficulty = "easy"
    source_conversation_id: str | None = None
    source_activity_id: str | None = None
    context_note: str | None = Field(default=None, max_length=400)


class QuestResponseOut(CamelModel):
    id: str
    user_id: str
    sender_name: str
    text_response: str | None = None
    audio_url: str | None = None
    duration_sec: int | None = None
    transcript: str | None = None
    language_code: str
    linked_conversation_id: str | None = None
    created_at: str


class QuestParticipantOut(CamelModel):
    user_id: str
    display_name: str
    participation_status: str
    completion_status: str
    points_earned: int
    completed_at: str | None = None


class FamilyQuestOut(CamelModel):
    id: str
    circle_id: str
    title: str
    description: str
    category: str
    instructions: list[str]
    difficulty: str
    quest_type: str
    status: str
    due_date: str | None = None
    points_reward: int
    ai_generated: bool
    created_by_model: str | None = None
    source_conversation_id: str | None = None
    source_activity_id: str | None = None
    source_memory_ids: list[str] = Field(default_factory=list)
    challenge_kind: str = "quest"
    verification_source: str = "self_reported"
    objective_type: str | None = None
    linked_room_id: str | None = None
    participants: list[QuestParticipantOut]
    responses: list[QuestResponseOut]
    my_status: str
    created_at: str


class QuestsDashboardOut(CamelModel):
    quests: list[FamilyQuestOut]
    collective_points: int
    completed_count: int
    weekly_streak: int
    badges: list[str]


ThreeGenCategory = Literal[
    "childhood_memories",
    "love_relationships",
    "career_ambitions",
    "happiness_and_life",
    "family_traditions",
    "technology_society",
    "parenting_education",
    "festivals_celebrations",
    "life_lessons",
    "dreams_aspirations",
    "custom",
]


class ThreeGenCreateIn(CamelModel):
    question: str = Field(min_length=4, max_length=400)
    category: ThreeGenCategory = "happiness_and_life"
    participant_user_ids: list[str] = Field(default_factory=list)
    allow_partial_comparison: bool = True
    source_conversation_id: str | None = None


class GenerationParticipantOut(CamelModel):
    user_id: str
    display_name: str
    relationship: str | None = None
    generation_label: str | None = None
    preferred_language: str
    response_status: str


class GenerationResponseOut(CamelModel):
    id: str
    user_id: str
    display_name: str
    relationship: str | None = None
    generation_label: str | None = None
    response_text: str | None = None
    original_audio_url: str | None = None
    duration_sec: int | None = None
    transcript: str | None = None
    original_language: str
    translated_text: str | None = None
    created_at: str


class PerspectiveComparisonOut(CamelModel):
    shared_themes: list[str]
    differences: list[str]
    highlights: list[str]
    summary: str
    suggested_followup_question: str | None = None
    model_id: str
    generated_at: str


class FamilyRoundtableOut(CamelModel):
    id: str
    title: str
    script: str
    narration_audio_url: str | None = None
    narration_language: str
    narration_duration_sec: int | None = None
    tts_model: str | None = None
    status: str
    next_quest_suggestion: str | None = None
    created_at: str


class ThreeGenActivityOut(CamelModel):
    id: str
    circle_id: str
    question: str
    category: str
    status: str
    allow_partial_comparison: bool
    source_conversation_id: str | None = None
    participants: list[GenerationParticipantOut]
    responses: list[GenerationResponseOut]
    comparison: PerspectiveComparisonOut | None = None
    roundtable: FamilyRoundtableOut | None = None
    created_at: str
    completed_at: str | None = None


# ---------------------------------------------------------------------------
# BaatLoop v4.0: Family Memory Engine, Hybrid RAG & Ask BaatLoop Chatbot
# ---------------------------------------------------------------------------
MemoryType = Literal["episodic", "semantic", "procedural"]
MemoryCategory = Literal["recipe", "tradition", "story", "event", "person", "fact", "document", "other"]
MemoryVisibility = Literal["private", "selected", "circle"]
MemoryApprovalStatus = Literal["pending", "approved", "rejected"]
MemorySourceType = Literal["voice", "text", "document", "conversation", "three_generations", "quest", "manual"]


class MemoryFactOut(CamelModel):
    field: str
    value: str
    source_quote: str = ""


class MemoryPermissionOut(CamelModel):
    user_id: str
    access_level: Literal["view", "edit"] = "view"


class MemoryRevisionOut(CamelModel):
    id: str
    revision_number: int
    previous_title: str
    new_title: str
    previous_content: str
    new_content: str
    modified_by: str | None = None
    changed_at: str


class FamilyMemoryOut(CamelModel):
    id: str
    circle_id: str
    source_id: str | None = None
    source_type: str = "manual"
    source_title: str | None = None
    source_audio_url: str | None = None
    title: str
    content: str
    facts: list[MemoryFactOut] = Field(default_factory=list)
    memory_type: MemoryType
    category: MemoryCategory
    contributor_id: str
    contributor_name: str
    original_language: str
    visibility: MemoryVisibility
    approval_status: MemoryApprovalStatus
    confidence: float
    is_active: bool
    is_outdated: bool
    revision_number: int
    permitted_user_ids: list[str] = Field(default_factory=list)
    revisions: list[MemoryRevisionOut] = Field(default_factory=list)
    created_at: str
    updated_at: str


class MemoryCreateIn(CamelModel):
    circle_id: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=2, max_length=240)
    content: str = Field(min_length=2, max_length=6000)
    memory_type: MemoryType = "semantic"
    category: MemoryCategory = "story"
    original_language: str = Field(default="en-IN", max_length=20)
    visibility: MemoryVisibility = "circle"
    permitted_user_ids: list[str] = Field(default_factory=list)
    facts: list[MemoryFactOut] = Field(default_factory=list)
    approve_immediately: bool = True

    @field_validator("title")
    @classmethod
    def check_title(cls, v: str) -> str:
        return _clean_no_control(v, field_label="Title", min_len=2)

    @field_validator("content")
    @classmethod
    def check_content(cls, v: str) -> str:
        return _clean_no_control(v, field_label="Content", min_len=2)


class MemoryExtractIn(CamelModel):
    circle_id: str = Field(min_length=1, max_length=128)
    source_type: MemorySourceType = "text"
    source_ref_id: str | None = None
    text: str = Field(min_length=4, max_length=6000)
    title: str | None = Field(default=None, max_length=240)
    original_language: str = Field(default="en-IN", max_length=20)
    visibility: MemoryVisibility = "circle"


class MemoryPatchIn(CamelModel):
    title: str | None = Field(default=None, min_length=2, max_length=240)
    content: str | None = Field(default=None, min_length=2, max_length=6000)
    memory_type: MemoryType | None = None
    category: MemoryCategory | None = None
    visibility: MemoryVisibility | None = None
    permitted_user_ids: list[str] | None = None
    is_outdated: bool | None = None
    facts: list[MemoryFactOut] | None = None


class MemoryApproveIn(CamelModel):
    decision: Literal["approve", "reject"] = "approve"
    visibility: MemoryVisibility | None = None
    permitted_user_ids: list[str] | None = None


class MemorySearchIn(CamelModel):
    circle_id: str = Field(min_length=1, max_length=128)
    query: str = Field(min_length=2, max_length=1000)
    top_k: int = Field(default=6, ge=1, le=20)
    category: MemoryCategory | None = None
    memory_type: MemoryType | None = None
    contributor_id: str | None = None
    document_id: str | None = None


class MemoryCitationOut(CamelModel):
    chunk_id: str
    memory_id: str | None = None
    document_id: str | None = None
    source_id: str | None = None
    title: str
    snippet: str
    category: str
    source_type: str
    contributor_name: str
    original_language: str
    page_number: int | None = None
    is_outdated: bool = False
    score: float
    created_at: str


class ChatActionPreviewOut(CamelModel):
    action_id: str
    action_type: Literal["create_family_quest", "propose_memory", "create_three_generations_activity"]
    title: str
    summary: str
    payload: dict[str, object]
    status: Literal["pending", "approved", "dismissed"] = "pending"
    created_id: str | None = None
    redirect_to: str | None = None


class ChatActionConfirmIn(CamelModel):
    circle_id: str = Field(min_length=1, max_length=128)
    action_type: Literal["create_family_quest", "propose_memory", "create_three_generations_activity"]
    payload: dict[str, object]
    message_id: str | None = None
    action_id: str | None = None


class ChatActionDismissIn(CamelModel):
    message_id: str = Field(min_length=1, max_length=128)
    action_id: str = Field(min_length=1, max_length=128)


class ChatMessageOut(CamelModel):
    id: str
    session_id: str
    role: Literal["user", "assistant"]
    content: str
    audio_url: str | None = None
    audio_duration_sec: int | None = None
    response_language: str = "en-IN"
    evidence_status: str = "grounded"  # grounded | insufficient | document_grounded | action_preview | general_note
    source_memories: list[MemoryCitationOut] = Field(default_factory=list)
    supporting_documents: list[MemoryCitationOut] = Field(default_factory=list)
    suggested_questions: list[str] = Field(default_factory=list)
    suggested_actions: list[ChatActionPreviewOut] = Field(default_factory=list)
    tts_unavailable_reason: str | None = None
    created_at: str


class ChatSessionOut(CamelModel):
    id: str
    circle_id: str
    title: str
    selected_language: str
    document_id: str | None = None
    created_at: str
    updated_at: str
    messages: list[ChatMessageOut] = Field(default_factory=list)


class ChatSessionCreateIn(CamelModel):
    circle_id: str = Field(min_length=1, max_length=128)
    title: str | None = Field(default=None, max_length=200)
    selected_language: str = Field(default="en-IN", max_length=20)
    document_id: str | None = None


class ChatMessageSendIn(CamelModel):
    text: str = Field(min_length=1, max_length=3000)
    language_code: str | None = Field(default=None, max_length=20)
    speak_reply: bool = False
    allow_general_fallback: bool = False

    @field_validator("text")
    @classmethod
    def check_text(cls, v: str) -> str:
        return _clean_no_control(v, field_label="Question", min_len=1)


class ChatActionConfirmOut(CamelModel):
    action_type: str
    created_id: str
    title: str
    redirect_to: str

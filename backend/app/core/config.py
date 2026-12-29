from functools import lru_cache
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    app_name: str = "BaatLoop API"
    api_prefix: str = "/api/v1"
    frontend_origins: str = "http://localhost:8080,http://localhost:5173"

    database_url: str = "sqlite+aiosqlite:///./baatloop.db"

    supabase_url: str = ""
    supabase_jwt_audience: str = "authenticated"
    supabase_jwt_secret: str = ""
    supabase_service_role_key: str = ""

    # Explicitly disabled in production even if set by accident.
    allow_dev_auth: bool = True
    dev_jwt_secret: str = "dev-only-secret-change-me"
    signing_secret: str = "dev-only-media-signing-secret-change-me"

    # Passwordless demo sign-in allowlist (strictly isolated demo accounts only).
    enable_demo_login: bool = True
    demo_login_emails: str = "judge@baatloop.app,nani.demo@baatloop.app"

    # Server-side Sarvam credentials & endpoints (never returned to browser).
    sarvam_api_key: str = ""
    sarvam_base_url: str = "https://api.sarvam.ai"
    sarvam_v2_base_url: str = "https://api.sarvam.ai/v2"

    default_chat_model: str = "sarvam-105b"
    interactive_chat_model: str = "sarvam-105b-conversations"
    default_stt_model: str = "saaras:v4"
    default_tts_model: str = "bulbul:v4-flash"
    default_translation_model: str = "mayura:v1"
    default_formal_translation_model: str = "sarvam-translate:v1"
    default_dictate_model: str = "dictate-v1-2026-11-05"
    default_decision_model: str = "sarvam-prism"
    default_embedding_model: str = "embeddinggemma-2"
    default_document_model: str = "sarvam-vision-v1"

    # Feature flags & credit guardrails.
    enable_provisioned_models: bool = False
    enable_dubbing: bool = False
    enable_voice_agents: bool = False
    enable_managed_agents: bool = False
    enable_whatsapp: bool = False
    credit_warning_threshold: float = 1500.0
    credit_reserve_threshold: float = 100.0
    credit_budget: float = 2000.0
    ai_rate_limit_per_user_per_minute: int = 20
    ai_rate_limit_per_circle_per_minute: int = 40

    # Sarvam Voice Agents (Samvaad) — AI Family Connect (server-side only).
    enable_live_calls: bool = False
    sarvam_voice_api_key: str = ""
    sarvam_org_id: str = ""
    sarvam_workspace_id: str = ""
    sarvam_voice_agent_app_id: str = ""
    sarvam_voice_agent_app_version: int = 1
    sarvam_voice_connection_id: str = ""
    sarvam_agent_phone_number: str = ""
    sarvam_voice_outbounds_base_url: str = "https://apps.sarvam.ai/api/outbounds/v1"
    sarvam_voice_analytics_base_url: str = "https://apps.sarvam.ai/api/analytics/v1"
    sarvam_voice_telephony_provider: str = "vobiz"  # vobiz | rented | plivo | exotel
    sarvam_exotel_transfer_configured: bool = False
    sarvam_voice_transfer_enabled: bool = False
    sarvam_transfer_destination_variable: str = "transfer_destination"
    sarvam_call_webhook_url: str = ""
    sarvam_call_webhook_token: str = ""
    sarvam_call_webhook_secret: str = ""
    sarvam_max_call_duration_seconds: int = 300
    sarvam_calls_per_user_per_hour: int = 5

    # WhatsApp provider: "twilio" (official Sarvam docs cookbook) or "meta" (Cloud API)
    whatsapp_provider: str = "twilio"
    whatsapp_phone_number_id: str = ""
    whatsapp_access_token: str = ""
    whatsapp_verify_token: str = ""
    whatsapp_app_secret: str = ""
    whatsapp_api_version: str = "v22.0"
    whatsapp_bot_display_number: str = ""

    # Twilio WhatsApp credentials (server-side only — never expose to browser)
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_whatsapp_from: str = ""  # e.g. whatsapp:+14155238886
    public_backend_url: str = ""  # used for Twilio signature check & signed MediaUrl callbacks

    # LiveKit WebRTC SFU for in-app 1:1 & group audio/video family calls (NOT PSTN / telephony).
    livekit_url: str = ""
    livekit_api_key: str = ""
    livekit_api_secret: str = ""
    livekit_token_ttl_seconds: int = 3600

    # Private storage & upload guardrails.
    storage_backend: str = "local"  # "local" or "supabase"
    local_storage_dir: str = "./.storage"
    max_audio_upload_mb: int = 20
    max_audio_duration_seconds: int = 180
    max_document_upload_mb: int = 15
    signed_url_ttl_seconds: int = 300
    ai_job_max_retries: int = 2
    request_timeout_seconds: float = 30.0

    @field_validator("api_prefix")
    @classmethod
    def normalize_prefix(cls, v: str) -> str:
        clean = "/" + v.strip("/")
        return clean if clean != "/" else ""

    @field_validator("sarvam_api_key", "sarvam_base_url", "sarvam_v2_base_url", "sarvam_voice_api_key")
    @classmethod
    def strip_sarvam_values(cls, v: str) -> str:
        return v.strip().strip('"').strip("'").strip()

    @field_validator("database_url")
    @classmethod
    def normalize_database_url(cls, v: str) -> str:
        clean = v.strip().strip('"').strip("'")
        if clean.startswith("postgres://"):
            return "postgresql+asyncpg://" + clean[len("postgres://") :]
        if clean.startswith("postgresql://"):
            return "postgresql+asyncpg://" + clean[len("postgresql://") :]
        return clean

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.frontend_origins.split(",") if o.strip()]

    @property
    def is_production(self) -> bool:
        return self.app_env.lower() == "production"

    @property
    def dev_auth_enabled(self) -> bool:
        return self.allow_dev_auth and not self.is_production

    @property
    def demo_login_email_set(self) -> set[str]:
        return {e.strip().lower() for e in self.demo_login_emails.split(",") if e.strip()}

    @property
    def sarvam_configured(self) -> bool:
        return bool(self.sarvam_api_key.strip())

    @property
    def effective_voice_api_key(self) -> str:
        return self.sarvam_voice_api_key.strip() or self.sarvam_api_key.strip()

    @property
    def voice_calls_missing_config(self) -> list[str]:
        missing: list[str] = []
        if not self.effective_voice_api_key:
            missing.append("SARVAM_VOICE_API_KEY (or SARVAM_API_KEY)")
        if not self.sarvam_org_id.strip():
            missing.append("SARVAM_ORG_ID")
        if not self.sarvam_workspace_id.strip():
            missing.append("SARVAM_WORKSPACE_ID")
        if not self.sarvam_voice_agent_app_id.strip():
            missing.append("SARVAM_VOICE_AGENT_APP_ID")
        if not self.sarvam_voice_connection_id.strip():
            missing.append("SARVAM_VOICE_CONNECTION_ID")
        if not self.sarvam_agent_phone_number.strip():
            missing.append("SARVAM_AGENT_PHONE_NUMBER")
        return missing

    @property
    def voice_calls_configured(self) -> bool:
        return len(self.voice_calls_missing_config) == 0

    @property
    def voice_transfer_block_reason(self) -> str | None:
        provider = self.sarvam_voice_telephony_provider.strip().lower()
        if not self.sarvam_voice_transfer_enabled:
            return "Call transfer is turned off (set SARVAM_VOICE_TRANSFER_ENABLED=true after configuring call_transfer in Sarvam)."
        if provider in ("vobiz", "rented", "sarvam"):
            return None
        if provider == "plivo":
            return None
        if provider == "exotel":
            if self.sarvam_exotel_transfer_configured:
                return None
            return "Exotel requires extra call-transfer applets in your Exotel App. Set SARVAM_EXOTEL_TRANSFER_CONFIGURED=true once verified."
        return f"Telephony provider '{provider or 'unknown'}' is not confirmed to support call_transfer. Use Vobiz (Rent from Sarvam) or Plivo."

    @property
    def voice_transfer_supported(self) -> bool:
        return self.voice_transfer_block_reason is None

    @property
    def whatsapp_configured(self) -> bool:
        if not self.enable_whatsapp:
            return False
        if self.whatsapp_provider.lower() == "twilio":
            return bool(
                self.twilio_account_sid.strip()
                and self.twilio_auth_token.strip()
                and self.twilio_whatsapp_from.strip()
            )
        return bool(self.whatsapp_phone_number_id.strip() and self.whatsapp_access_token.strip())


@lru_cache
def get_settings() -> Settings:
    return Settings()

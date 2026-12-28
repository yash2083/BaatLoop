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

    # Server-side Sarvam credentials & endpoints (never returned to browser).
    sarvam_api_key: str = ""
    sarvam_base_url: str = "https://api.sarvam.ai"
    sarvam_v2_base_url: str = "https://api.sarvam.ai/v2"

    default_chat_model: str = "sarvam-105b"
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
    def sarvam_configured(self) -> bool:
        return bool(self.sarvam_api_key.strip())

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

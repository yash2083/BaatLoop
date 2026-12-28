from app.core.config import Settings, get_settings
from app.services.whatsapp.client import WhatsAppClient
from app.services.whatsapp.twilio_client import TwilioWhatsAppClient


def get_whatsapp_client(settings: Settings | None = None) -> WhatsAppClient | TwilioWhatsAppClient:
    cfg = settings or get_settings()
    if cfg.whatsapp_provider.lower() == "twilio":
        return TwilioWhatsAppClient(cfg)
    return WhatsAppClient(cfg)

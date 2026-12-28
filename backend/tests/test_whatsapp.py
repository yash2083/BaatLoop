import hashlib
import hmac
import json

from sqlalchemy import select

from app.core.config import Settings
from app.db.session import get_session_factory
from app.models.entities import Message, WhatsAppLink
from app.services.messages.pipeline import MessageProcessingService
from app.services.sarvam.speech_to_text import TranscriptResult
from app.services.sarvam.text_to_speech import TtsResult
from app.services.sarvam.translation import TranslationResult
from app.services.whatsapp.handler import WhatsAppBotService
from tests.conftest import auth


class FakeWhatsAppClient:
    def __init__(self):
        self.sent_texts: list[tuple[str, str]] = []
        self.sent_audio: list[tuple[str, str]] = []
        self.uploads: list[bytes] = []

    async def send_text(self, to_phone: str, body: str) -> str:
        self.sent_texts.append((to_phone, body))
        return f"wamid.out.{len(self.sent_texts)}"

    async def upload_media(self, audio_bytes: bytes, **_kwargs) -> str:
        self.uploads.append(audio_bytes)
        return f"media.{len(self.uploads)}"

    async def send_audio(self, to_phone: str, media_id: str) -> str:
        self.sent_audio.append((to_phone, media_id))
        return f"wamid.aud.{len(self.sent_audio)}"

    async def download_media(self, _media_id: str) -> tuple[bytes, str]:
        return b"OGG_VOICE_NOTE", "audio/ogg"


class FakeSTT:
    async def transcribe(self, _bytes: bytes, **_kwargs) -> TranscriptResult:
        return TranscriptResult(text="ನಮಸ್ಕಾರ, ಊಟ ಆಯ್ತಾ?", language_code="kn-IN", model_id="saaras:v4", latency_ms=90)


class FakeTranslator:
    async def translate(self, text: str, *, source_language: str, target_language: str, style: str = "natural"):
        if target_language == "en-IN":
            return TranslationResult("Hello, did you eat?", "mayura:v1", style, 50)
        if target_language == "hi-IN":
            return TranslationResult("नमस्ते, खाना खाया?", "mayura:v1", style, 50)
        return TranslationResult(text, "passthrough", "identity", 0)


class FakeTTS:
    async def synthesize(self, _text: str, *, target_language: str, speaker: str | None = None):
        return TtsResult(b"RIFF_TTS_" + target_language.encode(), "audio/wav", 2, "bulbul:v4-flash", 100)


def _sign(body: bytes, secret: str) -> str:
    return "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


async def test_webhook_handshake_and_signature_check(client, monkeypatch):
    ac, _ = client
    monkeypatch.setenv("WHATSAPP_VERIFY_TOKEN", "my-verify-tok")
    monkeypatch.setenv("WHATSAPP_APP_SECRET", "my-app-secret")
    from app.core.config import get_settings

    get_settings.cache_clear()

    bad = await ac.get("/api/v1/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1234")
    assert bad.status_code == 403
    ok = await ac.get("/api/v1/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=my-verify-tok&hub.challenge=xyz")
    assert ok.status_code == 200
    assert ok.text == "xyz"

    payload = json.dumps({"entry": []}).encode()
    unsigned = await ac.post("/api/v1/whatsapp/webhook", content=payload, headers={"Content-Type": "application/json"})
    assert unsigned.status_code == 403
    signed = await ac.post(
        "/api/v1/whatsapp/webhook",
        content=payload,
        headers={"Content-Type": "application/json", "X-Hub-Signature-256": _sign(payload, "my-app-secret")},
    )
    assert signed.status_code == 200
    assert signed.json() == {"received": 0}


async def test_whatsapp_link_verify_voice_relay_notifications_and_stop(client):
    ac, _ = client
    # Setup circle with Meera (kn-IN), Arjun (en-IN), and Ravi (hi-IN, opted out via STOP)
    await ac.patch("/api/v1/profile", headers=auth("meera"), json={"displayName": "Meera", "preferredSpokenLanguage": "kn-IN"})
    circle_id = (await ac.post("/api/v1/circles", headers=auth("meera"), json={"name": "Rao"})).json()["id"]
    inv = (await ac.post(f"/api/v1/circles/{circle_id}/invites", headers=auth("meera"))).json()["token"]
    conv_id = (
        await ac.post(f"/api/v1/circles/{circle_id}/conversations", headers=auth("meera"), json={"title": "Home"})
    ).json()["id"]

    await ac.patch("/api/v1/profile", headers=auth("arjun"), json={"displayName": "Arjun", "preferredSpokenLanguage": "en-IN"})
    await ac.post(f"/api/v1/invites/{inv}/accept", headers=auth("arjun"))
    await ac.patch("/api/v1/profile", headers=auth("ravi"), json={"displayName": "Ravi", "preferredSpokenLanguage": "hi-IN"})
    await ac.post(f"/api/v1/invites/{inv}/accept", headers=auth("ravi"))

    # Link all three numbers; raw verification code must NOT be persisted in DB.
    m_link = (
        await ac.post(
            "/api/v1/whatsapp/link",
            headers=auth("meera"),
            json={"phone": "+91 90000 00001", "defaultCircleId": circle_id, "defaultConversationId": conv_id, "preferredLanguage": "kn-IN"},
        )
    ).json()
    a_link = (
        await ac.post(
            "/api/v1/whatsapp/link",
            headers=auth("arjun"),
            json={"phone": "+91 90000 00002", "defaultCircleId": circle_id, "defaultConversationId": conv_id, "preferredLanguage": "en-IN"},
        )
    ).json()
    r_link = (
        await ac.post(
            "/api/v1/whatsapp/link",
            headers=auth("ravi"),
            json={"phone": "+91 90000 00003", "defaultCircleId": circle_id, "defaultConversationId": conv_id, "preferredLanguage": "hi-IN"},
        )
    ).json()

    async with get_session_factory()() as db:
        row = (await db.execute(select(WhatsAppLink).where(WhatsAppLink.user_id == "meera"))).scalar_one()
        assert row.verified is False
        assert m_link["verificationCode"] != row.verification_code_hash

    wa = FakeWhatsAppClient()
    tr, tts = FakeTranslator(), FakeTTS()
    settings = Settings(
        enable_whatsapp=True,
        whatsapp_provider="meta",
        whatsapp_phone_number_id="12345",
        whatsapp_access_token="tok",
    )
    pipeline = MessageProcessingService(stt=FakeSTT(), translator=tr, tts=tts, settings=settings)  # type: ignore[arg-type]
    bot = WhatsAppBotService(wa_client=wa, translator=tr, tts=tts, pipeline=pipeline, settings=settings)  # type: ignore[arg-type]

    async with get_session_factory()() as db:
        # Verify all three via WhatsApp VERIFY <code>
        for phone, code in [
            ("919000000001", m_link["verificationCode"]),
            ("919000000002", a_link["verificationCode"]),
            ("919000000003", r_link["verificationCode"]),
        ]:
            res = await bot.handle_inbound_message(
                db, {"id": f"verify-{phone}", "from": phone, "type": "text", "text": {"body": f"VERIFY {code}"}}
            )
            assert res["status"] == "verified"

        # Ravi sends STOP -> must NOT receive notifications.
        stop_res = await bot.handle_inbound_message(
            db, {"id": "stop-ravi", "from": "919000000003", "type": "text", "text": {"body": "STOP"}}
        )
        assert stop_res["status"] == "opted_out"

        wa.sent_texts.clear()
        wa.sent_audio.clear()

        # Meera sends a Kannada voice note from WhatsApp -> relayed & translated to Arjun (en-IN) with audio!
        voice_payload = {"id": "voice-m1", "from": "919000000001", "type": "audio", "audio": {"id": "wa-aud-1"}}
        v1 = await bot.handle_inbound_message(db, voice_payload)
        assert v1["status"] == "voice_relayed"

        # Duplicate webhook retry is ignored idempotently.
        v2 = await bot.handle_inbound_message(db, voice_payload)
        assert v2["status"] == "duplicate"

        msgs = (await db.execute(select(Message).where(Message.conversation_id == conv_id))).scalars().all()
        assert len(msgs) == 1
        assert msgs[0].message_type == "voice"

        # Arjun received translated English notification + audio; Ravi (STOPped) did NOT.
        arjun_texts = [body for to, body in wa.sent_texts if to == "919000000002"]
        ravi_texts = [body for to, body in wa.sent_texts if to == "919000000003"]
        assert len(arjun_texts) == 1
        assert "Hello, did you eat?" in arjun_texts[0]
        assert len(ravi_texts) == 0
        assert any(to == "919000000002" for to, _ in wa.sent_audio)

        # Arjun sends LAST -> gets English text + audio back.
        wa.sent_texts.clear()
        last_res = await bot.handle_inbound_message(
            db, {"id": "last-a1", "from": "919000000002", "type": "text", "text": {"body": "LAST"}}
        )
        assert last_res["status"] == "last_sent"
        assert any("Hello, did you eat?" in body for to, body in wa.sent_texts if to == "919000000002")


async def test_twilio_webhook_signature_and_voice_payload(client, monkeypatch):
    import base64

    from app.api.v1.whatsapp import get_whatsapp_bot_service
    from app.core.config import get_settings

    ac, app = client
    token = "twilio-test-auth-token"
    monkeypatch.setenv("WHATSAPP_PROVIDER", "twilio")
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", token)
    monkeypatch.setenv("PUBLIC_BACKEND_URL", "https://api.baatloop.test")
    get_settings.cache_clear()

    seen: list[dict] = []

    class CaptureBot:
        async def handle_inbound_message(self, _db, msg: dict):
            seen.append(msg)
            return {"status": "ok"}

    app.dependency_overrides[get_whatsapp_bot_service] = lambda: CaptureBot()

    form = {
        "MessageSid": "SM123456",
        "From": "whatsapp:+919000000001",
        "NumMedia": "1",
        "MediaUrl0": "https://api.twilio.com/media/voice.ogg",
        "MediaContentType0": "audio/ogg",
    }
    bad = await ac.post("/api/v1/whatsapp/webhook/twilio", data=form)
    assert bad.status_code == 403

    cb_url = "https://api.baatloop.test/api/v1/whatsapp/webhook/twilio"
    sig_payload = cb_url + "".join(f"{k}{form[k]}" for k in sorted(form))
    sig = base64.b64encode(hmac.new(token.encode(), sig_payload.encode(), hashlib.sha1).digest()).decode()
    ok = await ac.post(
        "/api/v1/whatsapp/webhook/twilio",
        data=form,
        headers={"X-Twilio-Signature": sig},
    )
    assert ok.status_code == 200
    assert ok.text == '<?xml version="1.0" encoding="UTF-8"?><Response></Response>'
    assert seen == [
        {
            "id": "SM123456",
            "from": "+919000000001",
            "type": "audio",
            "audio": {"id": "https://api.twilio.com/media/voice.ogg", "mime_type": "audio/ogg"},
        }
    ]

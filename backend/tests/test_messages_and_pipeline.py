from app.api.v1.messages import get_chat_provider, get_pipeline_service
from app.core.errors import ProviderError
from app.services.messages.pipeline import MessageProcessingService
from app.services.sarvam.speech_to_text import TranscriptResult
from app.services.sarvam.text_to_speech import TtsResult
from app.services.sarvam.translation import TranslationResult
from tests.conftest import auth


class FakeSTT:
    def __init__(self, fail: bool = False):
        self.fail = fail
        self.calls = 0

    async def transcribe(self, audio_bytes: bytes, **_kwargs) -> TranscriptResult:
        self.calls += 1
        if self.fail:
            raise ProviderError("STT down", status_code=502, code="stt_failed")
        return TranscriptResult(text="ನಮಸ್ಕಾರ, ಹೇಗಿದ್ದೀಯ?", language_code="kn-IN", model_id="saaras:v4", latency_ms=120)


class FakeTranslator:
    def __init__(self, fail: bool = False):
        self.fail = fail
        self.calls = 0

    async def translate(self, text: str, *, source_language: str, target_language: str, style: str = "natural"):
        self.calls += 1
        if self.fail:
            raise ProviderError("Translate down", status_code=502, code="tr_failed")
        mapping = {
            "en-IN": "Hello, how are you?",
            "hi-IN": "नमस्ते, आप कैसे हैं?",
        }
        return TranslationResult(
            translated_text=mapping.get(target_language, text),
            model_id="mayura:v1" if style == "natural" else "sarvam-translate:v1",
            mode=style,
            latency_ms=80,
        )


class FakeTTS:
    def __init__(self, fail: bool = False):
        self.fail = fail
        self.calls = 0

    async def synthesize(self, text: str, *, target_language: str, speaker: str = "anushka"):
        self.calls += 1
        if self.fail:
            raise ProviderError("TTS down", status_code=502, code="tts_failed")
        return TtsResult(
            audio_bytes=b"RIFFFAKEWAVE",
            content_type="audio/wav",
            duration_sec=3,
            model_id="bulbul:v4-flash",
            latency_ms=150,
        )


class FakeChat:
    async def suggest_replies(self, _ctx: str, _lang: str) -> list[str]:
        return ["I am doing well!", "Calling tonight.", "Miss you all."]


async def _setup_family_conv(ac):
    await ac.patch("/api/v1/profile", headers=auth("meera"), json={"displayName": "Meera", "preferredSpokenLanguage": "kn-IN"})
    circle_id = (await ac.post("/api/v1/circles", headers=auth("meera"), json={"name": "Rao"})).json()["id"]
    inv = (await ac.post(f"/api/v1/circles/{circle_id}/invites", headers=auth("meera"))).json()["token"]
    for uid, lang in [("arjun", "en-IN"), ("priya", "en-IN"), ("ravi", "hi-IN")]:
        await ac.patch("/api/v1/profile", headers=auth(uid), json={"displayName": uid.title(), "preferredSpokenLanguage": lang})
        await ac.post(f"/api/v1/invites/{inv}/accept", headers=auth(uid))
    conv_id = (
        await ac.post(f"/api/v1/circles/{circle_id}/conversations", headers=auth("meera"), json={"title": "Sunday chat"})
    ).json()["id"]
    return circle_id, conv_id


async def test_text_idempotency_and_cursor(client):
    ac, _ = client
    _, conv_id = await _setup_family_conv(ac)

    headers = {**auth("arjun"), "Idempotency-Key": "msg-key-1"}
    r1 = await ac.post(f"/api/v1/conversations/{conv_id}/messages/text", headers=headers, json={"text": "Hi family"})
    r2 = await ac.post(f"/api/v1/conversations/{conv_id}/messages/text", headers=headers, json={"text": "Hi family"})
    assert r1.status_code == 201 and r2.status_code == 201
    assert r1.json()["id"] == r2.json()["id"]

    await ac.post(f"/api/v1/conversations/{conv_id}/messages/text", headers=auth("arjun"), json={"text": "Second"})
    page1 = await ac.get(f"/api/v1/conversations/{conv_id}/messages?limit=1", headers=auth("meera"))
    assert len(page1.json()) == 1
    assert "x-next-cursor" in page1.headers


async def test_voice_relay_dedup_signed_media_and_delete(client):
    ac, app = client
    stt, tr, tts = FakeSTT(), FakeTranslator(), FakeTTS()
    pipeline = MessageProcessingService(stt=stt, translator=tr, tts=tts)  # type: ignore[arg-type]
    app.dependency_overrides[get_pipeline_service] = lambda: pipeline
    app.dependency_overrides[get_chat_provider] = lambda: FakeChat()

    _, conv_id = await _setup_family_conv(ac)
    upload = await ac.post(
        f"/api/v1/conversations/{conv_id}/messages/voice",
        headers={**auth("meera"), "Idempotency-Key": "voice-1"},
        files={"audio": ("hello.webm", b"\x1a\x45\xdf\xa3WEBM_AUDIO_BYTES", "audio/webm")},
        data={"durationSec": "6", "caption": "Morning"},
    )
    assert upload.status_code == 201
    msg_id = upload.json()["id"]

    # After BackgroundTasks finishes, message is ready with deduplicated translations (en-IN once for Arjun+Priya, hi-IN once for Ravi).
    fetched = (await ac.get(f"/api/v1/messages/{msg_id}", headers=auth("arjun"))).json()
    assert fetched["processingStatus"] == "ready"
    assert fetched["originalTranscript"] == "ನಮಸ್ಕಾರ, ಹೇಗಿದ್ದೀಯ?"
    assert fetched["sourceLanguage"] == "kn-IN"
    langs = sorted(t["languageCode"] for t in fetched["translations"])
    assert langs == ["en-IN", "hi-IN"]
    assert stt.calls == 1
    assert tr.calls == 2
    assert tts.calls == 2

    # Signed media URLs serve private bytes; tampered token is rejected.
    media_res = await ac.get(fetched["originalAudioUrl"])
    assert media_res.status_code == 200
    assert media_res.content == b"\x1a\x45\xdf\xa3WEBM_AUDIO_BYTES"
    assert (await ac.get("/api/v1/media/signed/invalid.token")).status_code == 403

    # AI suggestions return drafts and do not create messages.
    before_count = len((await ac.get(f"/api/v1/conversations/{conv_id}/messages", headers=auth("arjun"))).json())
    sug = await ac.post(f"/api/v1/messages/{msg_id}/suggestions", headers=auth("arjun"))
    assert sug.status_code == 200
    assert len(sug.json()) == 3
    after_count = len((await ac.get(f"/api/v1/conversations/{conv_id}/messages", headers=auth("arjun"))).json())
    assert before_count == after_count

    # Deleting removes the message and blocks further access.
    assert (await ac.delete(f"/api/v1/messages/{msg_id}", headers=auth("meera"))).status_code == 204
    assert (await ac.get(f"/api/v1/messages/{msg_id}", headers=auth("arjun"))).status_code == 404


async def test_partial_failures_preserve_original_and_completed_stages(client):
    ac, app = client
    stt, tr, tts = FakeSTT(), FakeTranslator(), FakeTTS(fail=True)
    app.dependency_overrides[get_pipeline_service] = lambda: MessageProcessingService(stt=stt, translator=tr, tts=tts)  # type: ignore[arg-type]

    _, conv_id = await _setup_family_conv(ac)
    res = await ac.post(
        f"/api/v1/conversations/{conv_id}/messages/voice",
        headers=auth("meera"),
        files={"audio": ("note.webm", b"\x1a\x45\xdf\xa3AUDIO_DATA_BYTES", "audio/webm")},
        data={"durationSec": "5"},
    )
    msg_id = res.json()["id"]
    after_fail = (await ac.get(f"/api/v1/messages/{msg_id}", headers=auth("arjun"))).json()
    assert after_fail["processingStatus"] == "partial"
    assert "audio" in after_fail["failedSteps"]
    assert after_fail["originalTranscript"] == "ನಮಸ್ಕಾರ, ಹೇಗಿದ್ದೀಯ?"
    assert len(after_fail["translations"]) == 2
    assert (await ac.get(after_fail["originalAudioUrl"])).status_code == 200

    # Retrying with TTS healthy skips already-completed STT & translation!
    tts_ok = FakeTTS(fail=False)
    app.dependency_overrides[get_pipeline_service] = lambda: MessageProcessingService(stt=stt, translator=tr, tts=tts_ok)  # type: ignore[arg-type]
    await ac.post(f"/api/v1/messages/{msg_id}/retry", headers=auth("meera"))
    recovered = (await ac.get(f"/api/v1/messages/{msg_id}", headers=auth("arjun"))).json()
    assert recovered["processingStatus"] == "ready"
    assert stt.calls == 1
    assert tr.calls == 2
    assert tts_ok.calls == 2


async def test_stt_failure_keeps_original_audio_playable(client):
    ac, app = client
    app.dependency_overrides[get_pipeline_service] = lambda: MessageProcessingService(
        stt=FakeSTT(fail=True), translator=FakeTranslator(), tts=FakeTTS()  # type: ignore[arg-type]
    )
    _, conv_id = await _setup_family_conv(ac)
    res = await ac.post(
        f"/api/v1/conversations/{conv_id}/messages/voice",
        headers=auth("meera"),
        files={"audio": ("safe.webm", b"\x1a\x45\xdf\xa3ORIGINAL_SAFE_BYTES", "audio/webm")},
        data={"durationSec": "4"},
    )
    msg = (await ac.get(f"/api/v1/messages/{res.json()['id']}", headers=auth("arjun"))).json()
    assert msg["processingStatus"] == "failed"
    assert (await ac.get(msg["originalAudioUrl"])).content == b"\x1a\x45\xdf\xa3ORIGINAL_SAFE_BYTES"

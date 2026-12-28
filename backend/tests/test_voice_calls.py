import hashlib
import hmac
import json
from datetime import datetime, timezone

import httpx
import pytest

from app.api.v1.voice_calls import get_call_summary_chat, get_voice_agents_service
from app.core.config import get_settings
from app.services.sarvam.chat import ChatResult
from app.services.sarvam.voice_agents import VoiceAgentsService, is_within_calling_hours
from tests.conftest import auth


class FakeSummaryChat:
    async def generate(self, **_kwargs):
        return ChatResult(
            text="Grandmother said she had a lovely day and thanked Yash for checking in.",
            model_id="sarvam-105b-conversations",
            input_tokens=20,
            output_tokens=15,
            latency_ms=100,
        )


async def _setup_circle_with_two_members(ac):
    circle = (await ac.post("/api/v1/circles", headers=auth("yash"), json={"name": "Tiwary"})).json()
    circle_id = circle["id"]
    conv = (await ac.post(f"/api/v1/circles/{circle_id}/conversations", headers=auth("yash"), json={"title": "Family"})).json()
    inv = (await ac.post(f"/api/v1/circles/{circle_id}/invites", headers=auth("yash"))).json()
    await ac.post(f"/api/v1/invites/{inv['token']}/accept", headers=auth("grandma"))
    members = (await ac.get(f"/api/v1/circles/{circle_id}/members", headers=auth("yash"))).json()
    grandma = next(m for m in members if m["id"] == "grandma")
    return circle_id, conv["id"], grandma


def _configure_voice_env(monkeypatch, *, provider="vobiz", transfer=True, live=True, exotel_ok=False):
    monkeypatch.setenv("ENABLE_LIVE_CALLS", "true" if live else "false")
    monkeypatch.setenv("SARVAM_API_KEY", "sk_test_dummy_12345")
    monkeypatch.setenv("SARVAM_ORG_ID", "org-1")
    monkeypatch.setenv("SARVAM_WORKSPACE_ID", "ws-1")
    monkeypatch.setenv("SARVAM_VOICE_AGENT_APP_ID", "baatloop-agent")
    monkeypatch.setenv("SARVAM_VOICE_AGENT_APP_VERSION", "2")
    monkeypatch.setenv("SARVAM_VOICE_CONNECTION_ID", "vobiz-conn-1")
    monkeypatch.setenv("SARVAM_AGENT_PHONE_NUMBER", "+918040001111")
    monkeypatch.setenv("SARVAM_VOICE_TELEPHONY_PROVIDER", provider)
    monkeypatch.setenv("SARVAM_VOICE_TRANSFER_ENABLED", "true" if transfer else "false")
    monkeypatch.setenv("SARVAM_EXOTEL_TRANSFER_CONFIGURED", "true" if exotel_ok else "false")
    monkeypatch.setenv("SARVAM_CALL_WEBHOOK_URL", "https://example.test/api/v1/webhooks/sarvam/instant-outbound")
    monkeypatch.setenv("SARVAM_CALL_WEBHOOK_TOKEN", "wh_tok_secret_123")
    monkeypatch.setenv("SARVAM_CALL_WEBHOOK_SECRET", "whsec_test_hmac_key")
    get_settings.cache_clear()


def test_calling_hours_helper():
    # 04:00 UTC = 09:30 IST (inside 09:00-20:00)
    ok, _ = is_within_calling_hours("Asia/Kolkata", "09:00", "20:00", datetime(2026, 12, 28, 4, 0, tzinfo=timezone.utc))
    assert ok is True
    # 17:00 UTC = 22:30 IST (outside 09:00-20:00)
    blocked, msg = is_within_calling_hours("Asia/Kolkata", "09:00", "20:00", datetime(2026, 12, 28, 17, 0, tzinfo=timezone.utc))
    assert blocked is False
    assert "09:00–20:00" in msg


async def test_capabilities_and_missing_config_and_provider_gating(client, monkeypatch: pytest.MonkeyPatch):
    ac, _ = client
    circle_id, _, grandma = await _setup_circle_with_two_members(ac)

    # Default dev config disables live calls and transfer.
    caps = (await ac.get("/api/v1/voice-calls/capabilities", headers=auth("yash"))).json()
    assert caps["liveCallsEnabled"] is False
    assert caps["configured"] is False
    assert caps["transferSupported"] is False

    # Invalid phone rejected.
    bad_phone = await ac.patch(
        f"/api/v1/family-members/{grandma['memberRecordId']}/call-settings",
        headers=auth("yash"),
        json={"phone": "123"},
    )
    assert bad_phone.status_code == 400

    # Save valid E.164 recipient phone.
    ok_phone = await ac.patch(
        f"/api/v1/family-members/{grandma['memberRecordId']}/call-settings",
        headers=auth("yash"),
        json={"phone": "+919876500001", "callingHoursStart": "00:00", "callingHoursEnd": "23:59"},
    )
    assert ok_phone.status_code == 200
    assert ok_phone.json()["phoneMasked"] == "+********0001"

    # Unverified caller phone rejected for Connect Me.
    res = await ac.post(
        "/api/v1/voice-calls",
        headers=auth("yash"),
        json={
            "familyMemberId": grandma["memberRecordId"],
            "callMode": "connect_me",
            "preferredLanguage": "hi-IN",
            "callPurpose": "General conversation",
            "confirmAuthorized": True,
            "confirmTransferPhone": True,
        },
    )
    assert res.status_code == 400

    # Register & verify caller phone.
    reg = (await ac.post("/api/v1/voice-calls/phone", headers=auth("yash"), json={"phone": "+919876500099"})).json()
    assert reg["verified"] is False
    assert reg["devVerificationCode"]
    ver = (await ac.post("/api/v1/voice-calls/phone/verify", headers=auth("yash"), json={"code": reg["devVerificationCode"]})).json()
    assert ver["verified"] is True

    # Missing config / live calls disabled returns 503.
    disabled = await ac.post(
        "/api/v1/voice-calls",
        headers=auth("yash"),
        json={
            "familyMemberId": grandma["memberRecordId"],
            "callMode": "connect_me",
            "preferredLanguage": "hi-IN",
            "callPurpose": "General conversation",
            "confirmAuthorized": True,
            "confirmTransferPhone": True,
        },
    )
    assert disabled.status_code == 503

    # Exotel without extra transfer config disables Connect Me.
    _configure_voice_env(monkeypatch, provider="exotel", transfer=True, live=True, exotel_ok=False)
    caps2 = (await ac.get("/api/v1/voice-calls/capabilities", headers=auth("yash"))).json()
    assert caps2["transferSupported"] is False
    assert "Exotel" in (caps2["transferBlockReason"] or "")


async def test_connect_me_payload_permissions_dnc_and_provider_error(client, monkeypatch: pytest.MonkeyPatch):
    ac, app = client
    circle_id, conv_id, grandma = await _setup_circle_with_two_members(ac)
    _configure_voice_env(monkeypatch, provider="vobiz", transfer=True, live=True)

    # Non-member cannot touch call settings or initiate call.
    assert (
        await ac.patch(
            f"/api/v1/family-members/{grandma['memberRecordId']}/call-settings",
            headers=auth("stranger"),
            json={"phone": "+919876500001"},
        )
    ).status_code == 403

    await ac.patch(
        f"/api/v1/family-members/{grandma['memberRecordId']}/call-settings",
        headers=auth("yash"),
        json={
            "phone": "+919876500001",
            "callingHoursStart": "00:00",
            "callingHoursEnd": "23:59",
            "allowTranscriptRetention": True,
        },
    )
    reg = (await ac.post("/api/v1/voice-calls/phone", headers=auth("yash"), json={"phone": "+919876500099"})).json()
    await ac.post("/api/v1/voice-calls/phone/verify", headers=auth("yash"), json={"code": reg["devVerificationCode"]})

    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["api_key"] = request.headers.get("X-API-Key")
        captured["body"] = json.loads(request.content.decode("utf-8"))
        return httpx.Response(201, json={"attempt_id": "att-12345"})

    app.dependency_overrides[get_voice_agents_service] = lambda: VoiceAgentsService(
        settings=get_settings(),
        transport=httpx.MockTransport(handler),
    )

    created = await ac.post(
        "/api/v1/voice-calls",
        headers=auth("yash"),
        json={
            "familyMemberId": grandma["memberRecordId"],
            "callMode": "connect_me",
            "preferredLanguage": "hi-IN",
            "callPurpose": "Birthday greeting",
            "initialContext": "Wish her a joyful birthday",
            "conversationId": conv_id,
            "confirmAuthorized": True,
            "confirmTransferPhone": True,
            "allowTranscriptRetention": True,
        },
    )
    assert created.status_code == 201
    body = created.json()
    assert body["sarvamAttemptId"] == "att-12345"
    assert body["status"] == "submitted"
    assert body["transferStatus"] == "not_attempted"
    assert captured["url"] == "https://apps.sarvam.ai/api/outbounds/v1/orgs/org-1/workspaces/ws-1/outbounds"
    assert captured["api_key"] == "sk_test_dummy_12345"
    assert captured["body"]["app_config"]["agent_variables"]["transfer_destination"] == "+919876500099"
    assert captured["body"]["app_config"]["app_overrides"]["initial_language_name"] == "hi-IN"
    assert captured["body"]["user_config"]["user_phone_number"] == "+919876500001"

    # Cancel once submitted returns 409 (no fake cancel).
    cancel = await ac.post(f"/api/v1/voice-calls/{body['id']}/cancel", headers=auth("yash"))
    assert cancel.status_code == 409

    # Stranger cannot view call.
    assert (await ac.get(f"/api/v1/voice-calls/{body['id']}", headers=auth("stranger"))).status_code == 403

    # Do Not Call blocks subsequent calls.
    await ac.patch(
        f"/api/v1/family-members/{grandma['memberRecordId']}/call-settings",
        headers=auth("yash"),
        json={"doNotCall": True},
    )
    blocked = await ac.post(
        "/api/v1/voice-calls",
        headers=auth("yash"),
        json={
            "familyMemberId": grandma["memberRecordId"],
            "callMode": "ai_checkin",
            "preferredLanguage": "hi-IN",
            "callPurpose": "General conversation",
            "confirmAuthorized": True,
            "confirmTransferPhone": False,
        },
    )
    assert blocked.status_code == 403

    # Provider 500 error marks call failed cleanly.
    await ac.patch(
        f"/api/v1/family-members/{grandma['memberRecordId']}/call-settings",
        headers=auth("yash"),
        json={"doNotCall": False},
    )
    app.dependency_overrides[get_voice_agents_service] = lambda: VoiceAgentsService(
        settings=get_settings(),
        transport=httpx.MockTransport(lambda _req: httpx.Response(500, json={"message": "carrier down"})),
    )
    failed = await ac.post(
        "/api/v1/voice-calls",
        headers=auth("yash"),
        json={
            "familyMemberId": grandma["memberRecordId"],
            "callMode": "ai_checkin",
            "preferredLanguage": "hi-IN",
            "callPurpose": "General conversation",
            "confirmAuthorized": True,
            "confirmTransferPhone": False,
        },
    )
    assert failed.status_code == 500
    history = (await ac.get(f"/api/v1/voice-calls?circleId={circle_id}", headers=auth("yash"))).json()
    assert any(h["status"] == "failed" and "carrier down" in (h["failureReason"] or "") for h in history)


async def test_webhook_auth_idempotency_transfer_honesty_and_retention(client, monkeypatch: pytest.MonkeyPatch):
    ac, app = client
    circle_id, conv_id, grandma = await _setup_circle_with_two_members(ac)
    _configure_voice_env(monkeypatch, provider="vobiz", transfer=True, live=True)

    await ac.patch(
        f"/api/v1/family-members/{grandma['memberRecordId']}/call-settings",
        headers=auth("yash"),
        json={
            "phone": "+919876500001",
            "callingHoursStart": "00:00",
            "callingHoursEnd": "23:59",
            "allowTranscriptRetention": True,
        },
    )
    reg = (await ac.post("/api/v1/voice-calls/phone", headers=auth("yash"), json={"phone": "+919876500099"})).json()
    await ac.post("/api/v1/voice-calls/phone/verify", headers=auth("yash"), json={"code": reg["devVerificationCode"]})

    attempts = iter(["att-connected-unverified", "att-transfer-ok", "att-no-answer", "att-checkin"])

    def mock_handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            return httpx.Response(201, json={"attempt_id": next(attempts)})
        # Analytics lookup for att-transfer-ok interaction
        if "int-ok" in str(request.url):
            return httpx.Response(
                200,
                json={"interactions": [{"interaction_id": "int-ok", "end_reason": "CALL_TRANSFER", "transfer_answered": True}]},
            )
        return httpx.Response(200, json={"interactions": []})

    app.dependency_overrides[get_voice_agents_service] = lambda: VoiceAgentsService(
        settings=get_settings(),
        transport=httpx.MockTransport(mock_handler),
    )
    app.dependency_overrides[get_call_summary_chat] = lambda: FakeSummaryChat()

    async def start(mode: str, retain: bool = True):
        return (
            await ac.post(
                "/api/v1/voice-calls",
                headers=auth("yash"),
                json={
                    "familyMemberId": grandma["memberRecordId"],
                    "callMode": mode,
                    "preferredLanguage": "hi-IN",
                    "callPurpose": "General conversation",
                    "conversationId": conv_id,
                    "confirmAuthorized": True,
                    "confirmTransferPhone": mode == "connect_me",
                    "allowTranscriptRetention": retain,
                },
            )
        ).json()

    c_unv = await start("connect_me", retain=False)
    c_ok = await start("connect_me", retain=True)
    c_no = await start("connect_me", retain=False)
    c_chk = await start("ai_checkin", retain=True)

    # Unauthenticated webhook rejected.
    bad_wh = await ac.post(
        "/api/v1/webhooks/sarvam/instant-outbound",
        json={"attempt_id": c_unv["sarvamAttemptId"], "status": "connected"},
    )
    assert bad_wh.status_code == 403

    def sign(body_bytes: bytes) -> str:
        return "sha256=" + hmac.new(b"whsec_test_hmac_key", body_bytes, hashlib.sha256).hexdigest()

    # 1) Connected alone does NOT falsely claim human transfer succeeded, and retention=False drops transcript.
    p1 = json.dumps(
        {
            "attempt_id": "att-connected-unverified",
            "status": "connected",
            "duration": 42,
            "interaction_id": "int-unv",
            "interaction_transcript": [{"role": "user", "text": "Namaste"}],
        }
    ).encode()
    r1 = await ac.post(
        "/api/v1/webhooks/sarvam/instant-outbound",
        content=p1,
        headers={"Content-Type": "application/json", "Sarvam-Signature": sign(p1)},
    )
    assert r1.status_code == 200
    d1 = (await ac.get(f"/api/v1/voice-calls/{c_unv['id']}", headers=auth("yash"))).json()
    assert d1["transferStatus"] == "unverified"
    assert d1["status"] == "connected"
    assert d1["transcriptAvailable"] is False

    # 2) Analytics-verified transfer marks succeeded & idempotent repeat is ignored.
    p2 = json.dumps({"attempt_id": "att-transfer-ok", "status": "connected", "duration": 180, "interaction_id": "int-ok"}).encode()
    assert (await ac.post("/api/v1/webhooks/sarvam/instant-outbound?token=wh_tok_secret_123", content=p2, headers={"Content-Type": "application/json"})).status_code == 200
    dup = (await ac.post("/api/v1/webhooks/sarvam/instant-outbound?token=wh_tok_secret_123", content=p2, headers={"Content-Type": "application/json"})).json()
    assert dup["duplicate"] is True
    d2 = (await ac.get(f"/api/v1/voice-calls/{c_ok['id']}", headers=auth("yash"))).json()
    assert d2["status"] == "transferred"
    assert d2["transferStatus"] == "succeeded"

    # 3) no_answer handled cleanly.
    p3 = json.dumps({"attempt_id": "att-no-answer", "status": "no_answer"}).encode()
    assert (await ac.post("/api/v1/webhooks/sarvam/instant-outbound?token=wh_tok_secret_123", content=p3, headers={"Content-Type": "application/json"})).status_code == 200
    d3 = (await ac.get(f"/api/v1/voice-calls/{c_no['id']}", headers=auth("yash"))).json()
    assert d3["status"] == "no_answer"
    assert d3["transferStatus"] == "not_attempted"

    # 4) AI check-in saves transcript (when consented), summarizes, posts to conversation, and allows deletion.
    p4 = json.dumps(
        {
            "attempt_id": "att-checkin",
            "status": "connected",
            "duration": 55,
            "interaction_transcript": [{"role": "assistant", "text": "How are you?"}, {"role": "user", "text": "I am doing well!"}],
        }
    ).encode()
    assert (await ac.post("/api/v1/webhooks/sarvam/instant-outbound?token=wh_tok_secret_123", content=p4, headers={"Content-Type": "application/json"})).status_code == 200
    d4 = (await ac.get(f"/api/v1/voice-calls/{c_chk['id']}", headers=auth("yash"))).json()
    assert d4["status"] == "completed"
    assert d4["transcriptAvailable"] is True
    assert "lovely day" in (d4["summary"] or "")

    msgs = (await ac.get(f"/api/v1/conversations/{conv_id}/messages", headers=auth("yash"))).json()
    assert any("AI Family Check-in" in (m["textBody"] or "") for m in msgs)

    deleted = (await ac.delete(f"/api/v1/voice-calls/{c_chk['id']}/content", headers=auth("yash"))).json()
    assert deleted["transcriptAvailable"] is False
    assert deleted["summary"] is None

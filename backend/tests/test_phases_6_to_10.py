import json

from sqlalchemy import select

from app.api.v1.circles import get_prompt_chat_provider, get_prompt_decision_service
from app.db.session import get_session_factory
from app.models.entities import AiJobRun
from app.services.sarvam.chat import ChatResult
from app.services.sarvam.decisions import DecisionResult
from tests.conftest import auth


class FakePromptChat:
    async def generate(self, **_kwargs) -> ChatResult:
        return ChatResult(
            text=json.dumps({
                "prompts": [
                    "What dish reminds you of home?",
                    "Share one small moment from today.",
                    "What song did your grandparents hum?",
                ]
            }),
            model_id="sarvam-105b-conversations",
            input_tokens=20,
            output_tokens=28,
            latency_ms=110,
        )


class FakeRecapChat:
    async def generate(self, **_kwargs) -> ChatResult:
        return ChatResult(
            text="- Meera greeted everyone.\n- Arjun plans to visit on Sunday.",
            model_id="sarvam-105b-conversations",
            input_tokens=30,
            output_tokens=18,
            latency_ms=95,
        )


class FakePrism:
    async def score_choices(self, *, choices: list[str], **_kwargs) -> DecisionResult:
        chosen = choices[1] if len(choices) > 1 else choices[0]
        return DecisionResult(
            label=chosen,
            scores={c: (0.72 if c == chosen else 0.14) for c in choices},
            model_id="sarvam-prism",
            latency_ms=70,
        )


async def test_prism_ranked_prompt_and_weekly_recap(client):
    ac, app = client
    circle_id = (await ac.post("/api/v1/circles", headers=auth("meera"), json={"name": "Rao"})).json()["id"]

    # Non-member cannot access prompt generation or recap.
    assert (await ac.post(f"/api/v1/circles/{circle_id}/prompt/generate", headers=auth("eve"))).status_code == 403
    assert (await ac.get(f"/api/v1/circles/{circle_id}/recap", headers=auth("eve"))).status_code == 403

    # Empty recap needs no LLM call.
    empty = (await ac.get(f"/api/v1/circles/{circle_id}/recap", headers=auth("meera"))).json()
    assert empty["messageCount"] == 0
    assert empty["aiGenerated"] is False

    # Generate & rank daily prompt with Prism.
    app.dependency_overrides[get_prompt_chat_provider] = lambda: FakePromptChat()
    app.dependency_overrides[get_prompt_decision_service] = lambda: FakePrism()
    gen = await ac.post(f"/api/v1/circles/{circle_id}/prompt/generate", headers=auth("meera"))
    assert gen.status_code == 200
    body = gen.json()
    assert body["question"] == "Share one small moment from today."
    assert body["selectedBy"] == "sarvam-prism"
    assert body["candidatesConsidered"] == 3
    assert body["aiGenerated"] is True

    # Add a message and generate weekly recap.
    conv_id = (
        await ac.post(f"/api/v1/circles/{circle_id}/conversations", headers=auth("meera"), json={"title": "Home"})
    ).json()["id"]
    msg = (
        await ac.post(
            f"/api/v1/conversations/{conv_id}/messages/text",
            headers=auth("meera"),
            json={"text": "PRIVATE_SECRET_FAMILY_TEXT"},
        )
    ).json()

    app.dependency_overrides[get_prompt_chat_provider] = lambda: FakeRecapChat()
    recap = (await ac.get(f"/api/v1/circles/{circle_id}/recap", headers=auth("meera"))).json()
    assert recap["aiGenerated"] is True
    assert recap["messageCount"] == 1
    assert "Meera" in recap["summary"]

    # Flag translation stores redacted ledger event (no message text).
    flag = await ac.post(
        f"/api/v1/messages/{msg['id']}/translations/flag",
        headers=auth("meera"),
        json={"targetLanguage": "kn-IN"},
    )
    assert flag.status_code == 200
    assert flag.json()["flagged"] is True
    async with get_session_factory()() as db:
        runs = (await db.execute(select(AiJobRun).where(AiJobRun.job_type == "translation_flag"))).scalars().all()
        assert len(runs) == 1
        assert runs[0].error_code == "user_flagged_quality:kn-IN"
        assert runs[0].model_id != "kn-IN"


async def test_dubbing_consent_voice_agent_and_managed_agent_gates(client):
    ac, _ = client
    circle_id = (await ac.post("/api/v1/circles", headers=auth("asha"), json={"name": "Home"})).json()["id"]

    # Dubbing refuses unconsented ownership; when consented, honest 503 while disabled.
    unconsented = await ac.post(
        "/api/v1/dubbing/jobs",
        headers=auth("asha"),
        json={"sourceLanguage": "kn-IN", "targetLanguage": "en-IN", "mediaUrl": "https://example.com/v.mp4", "consentedOwnership": False},
    )
    assert unconsented.status_code == 400
    disabled = await ac.post(
        "/api/v1/dubbing/jobs",
        headers=auth("asha"),
        json={"sourceLanguage": "kn-IN", "targetLanguage": "en-IN", "mediaUrl": "https://example.com/v.mp4", "consentedOwnership": True},
    )
    assert disabled.status_code == 503

    # Managed Agents recap draft is admin-only and flag-gated.
    ma = await ac.post(f"/api/v1/circles/{circle_id}/recap/managed-draft", headers=auth("asha"))
    assert ma.status_code == 503

    # Voice-agent consent grant -> read -> revoke.
    assert (await ac.get("/api/v1/voice-agent/consent", headers=auth("asha"))).json() == []
    await ac.post(
        "/api/v1/voice-agent/consent",
        headers=auth("asha"),
        json={"consentType": "voice_agent_calls", "granted": True, "scope": {"frequency": "weekly"}},
    )
    listed = (await ac.get("/api/v1/voice-agent/consent", headers=auth("asha"))).json()
    assert listed[0]["granted"] is True
    assert listed[0]["consentType"] == "voice_agent_calls"
    await ac.post(
        "/api/v1/voice-agent/consent",
        headers=auth("asha"),
        json={"consentType": "voice_agent_calls", "granted": False},
    )
    listed2 = (await ac.get("/api/v1/voice-agent/consent", headers=auth("asha"))).json()
    assert listed2[0]["granted"] is False

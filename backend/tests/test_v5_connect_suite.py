import json

import jwt

from app.api.v1.calls import get_calls_embedder, get_calls_llm
from app.api.v1.chains import get_chain_llm
from app.api.v1.learning import get_learning_llm
from app.api.v1.nudges import get_nudge_llm
from app.core.config import Settings, get_settings
from app.services.connection_score import _score_from_counts
from app.services.livekit import mint_room_token
from app.services.sarvam.chat import ChatResult
from app.services.sarvam.embeddings import EmbeddingResult
from tests.conftest import auth


class FakeLlm:
    def __init__(self, payload: dict):
        self.payload = payload

    async def generate(self, **_kwargs):
        return ChatResult(
            text=json.dumps(self.payload),
            model_id="sarvam-105b-conversations",
            input_tokens=60,
            output_tokens=50,
            latency_ms=110,
        )


class FakeEmb:
    async def embed_documents(self, chunks, **_kwargs):
        return EmbeddingResult(vectors=[[0.9, 0.1, 0.0] for _ in chunks], model_id="embeddinggemma-2", latency_ms=15)

    async def embed_query(self, _q, **_kwargs):
        return EmbeddingResult(vectors=[[0.9, 0.1, 0.0]], model_id="embeddinggemma-2", latency_ms=10)


async def _setup_family(ac):
    circle = (await ac.post("/api/v1/circles", headers=auth("yash"), json={"name": "Sharma Family"})).json()
    cid = circle["id"]
    for uid in ("grandma", "mom"):
        inv = (await ac.post(f"/api/v1/circles/{cid}/invites", headers=auth("yash"))).json()
        await ac.post(f"/api/v1/invites/{inv['token']}/accept", headers=auth(uid))
    return cid


def test_connection_score_ignores_call_duration_and_caps_cleanly():
    s1, _ = _score_from_counts(
        calls_completed=1, voice_messages=1, members_participated=2, total_members=4,
        activities_completed=1, memories_contributed=0,
    )
    # Same counts must produce exact same score (formula takes NO duration input at all!).
    s2, breakdown = _score_from_counts(
        calls_completed=1, voice_messages=1, members_participated=2, total_members=4,
        activities_completed=1, memories_contributed=0,
    )
    assert s1 == s2 and 0 <= s1 <= 100
    assert breakdown["completedCalls"] == 8
    assert breakdown["membersBreadth"] == 12


def test_livekit_token_jwt_claims():
    cfg = Settings(livekit_url="wss://test.livekit.cloud", livekit_api_key="LKKEY123", livekit_api_secret="super-secret-value-1234567890")
    token, url, exp = mint_room_token(room_name="baatloop-abc", identity="yash", display_name="Yash", settings=cfg)
    assert url == "wss://test.livekit.cloud"
    decoded = jwt.decode(token, "super-secret-value-1234567890", algorithms=["HS256"])
    assert decoded["sub"] == "yash"
    assert decoded["video"]["room"] == "baatloop-abc"
    assert decoded["video"]["roomJoin"] is True
    assert decoded["exp"] == exp


async def test_calling_lifecycle_livekit_gate_companion_and_post_call(client):
    ac, app = client
    cid = await _setup_family(ac)

    # Capabilities report honest unconfigured state by default.
    caps = (await ac.get("/api/v1/calls/capabilities", headers=auth("yash"))).json()
    assert caps["provider"] == "livekit"
    assert "configured" in caps

    # Create 1:1 call + duplicate ringing guard.
    r1 = (
        await ac.post(
            "/api/v1/calls/rooms",
            headers=auth("yash"),
            json={"circleId": cid, "title": "Sunday call with Grandma", "callType": "video", "participantUserIds": ["grandma"]},
        )
    ).json()
    r2 = (
        await ac.post(
            "/api/v1/calls/rooms",
            headers=auth("yash"),
            json={"circleId": cid, "title": "Duplicate", "callType": "video", "participantUserIds": ["grandma"]},
        )
    ).json()
    assert r1["id"] == r2["id"]

    # Unauthorized non-member cannot fetch room or mint token.
    assert (await ac.get(f"/api/v1/calls/rooms/{r1['id']}", headers=auth("stranger"))).status_code == 403
    assert (await ac.post(f"/api/v1/calls/rooms/{r1['id']}/token", headers=auth("stranger"))).status_code == 403

    # Non-invited circle member cannot mint token for a private 1:1 call!
    assert (await ac.post(f"/api/v1/calls/rooms/{r1['id']}/token", headers=auth("mom"))).status_code == 403

    # Without LiveKit creds, token endpoint honestly returns 503 livekit_not_configured.
    app.dependency_overrides[get_settings] = lambda: Settings(
        app_env="test", allow_dev_auth=True, livekit_url="", livekit_api_key="", livekit_api_secret=""
    )
    tok_resp = await ac.post(f"/api/v1/calls/rooms/{r1['id']}/token", headers=auth("yash"))
    assert tok_resp.status_code == 503
    assert tok_resp.json()["error"]["code"] == "livekit_not_configured"
    app.dependency_overrides.pop(get_settings, None)

    # AI Call Companion (zero audio monitoring) + accept + end + post-call PENDING memory.
    app.dependency_overrides[get_calls_llm] = lambda: FakeLlm(
        {"starters": ["Ask about childhood home"], "followUpIdeas": ["Save one recipe note"]}
    )
    app.dependency_overrides[get_calls_embedder] = lambda: FakeEmb()
    comp = (await ac.post(f"/api/v1/calls/rooms/{r1['id']}/companion", headers=auth("yash"), json={"phase": "before"})).json()
    assert comp["audioMonitored"] is False
    assert comp["starters"]

    assert (await ac.post(f"/api/v1/calls/rooms/{r1['id']}/respond", headers=auth("grandma"), json={"action": "accept"})).json()["status"] == "active"
    ended = (await ac.post(f"/api/v1/calls/rooms/{r1['id']}/respond", headers=auth("yash"), json={"action": "end"})).json()
    assert ended["status"] == "ended"

    note = (
        await ac.post(
            f"/api/v1/calls/rooms/{r1['id']}/post-call-note",
            headers=auth("yash"),
            json={"note": "Grandma shared her school story.", "proposeMemory": True},
        )
    ).json()
    assert note["proposedMemoryId"]
    # Post-call memory must start PENDING (never auto-approved!).
    mem = (await ac.get(f"/api/v1/memories/{note['proposedMemoryId']}", headers=auth("yash"))).json()
    assert mem["approvalStatus"] == "pending"


async def test_nudges_chains_privacy_ask_grandma_and_score(client):
    ac, app = client
    cid = await _setup_family(ac)

    # 1) Nudges generate + snooze + dismiss.
    app.dependency_overrides[get_nudge_llm] = lambda: FakeLlm(
        {
            "title": "Ask Grandma about Chhath Puja",
            "reason": "Based on your shared festival tradition",
            "suggestedQuestion": "What was Chhath Puja like in your hometown?",
            "nudgeType": "memory_followup",
        }
    )
    nudge = (await ac.post("/api/v1/nudges/generate", headers=auth("yash"), json={"circleId": cid})).json()
    assert nudge["status"] == "active"
    snoozed = (await ac.patch(f"/api/v1/nudges/{nudge['id']}", headers=auth("yash"), json={"status": "snoozed", "snoozeHours": 24})).json()
    assert snoozed["status"] == "snoozed"
    # Stranger cannot touch Yash's nudge.
    assert (await ac.patch(f"/api/v1/nudges/{nudge['id']}", headers=auth("mom"), json={"status": "dismissed"})).status_code == 403

    # 2) Voice Message Chain forwarding privacy: mom receives ONLY the forwarded message, NOT sibling messages!
    priv_conv = (await ac.post(f"/api/v1/circles/{cid}/conversations", headers=auth("yash"), json={"title": "Private thread"})).json()
    msg1 = (await ac.post(f"/api/v1/conversations/{priv_conv['id']}/messages/text", headers=auth("grandma"), json={"text": "Grandma childhood story."})).json()
    await ac.post(f"/api/v1/conversations/{priv_conv['id']}/messages/text", headers=auth("yash"), json={"text": "Sibling secret message that must NOT leak."})

    fwd = (
        await ac.post(
            f"/api/v1/chains/messages/{msg1['id']}/forward",
            headers=auth("yash"),
            json={"targetUserIds": ["mom"], "noteQuestion": "Mom, do you remember this story?"},
        )
    ).json()
    chain = (await ac.get(f"/api/v1/chains/{fwd['conversationId']}", headers=auth("mom"))).json()
    assert len(chain["items"]) == 1
    assert "childhood story" in chain["items"][0]["textBody"].lower()
    assert "secret message" not in json.dumps(chain).lower()

    app.dependency_overrides[get_chain_llm] = lambda: FakeLlm(
        {"summary": "A story passed forward.", "followUpQuestion": "Do you remember the place?", "suggestGroupCall": True, "groupCallReason": "Great for a group call."}
    )
    cs = (await ac.post(f"/api/v1/chains/{fwd['conversationId']}/summary", headers=auth("yash"))).json()
    assert "summary" in cs

    # 3) Ask Grandma weekly learning + complete + pending memory proposal.
    app.dependency_overrides[get_learning_llm] = lambda: FakeLlm(
        {"category": "recipe", "question": "How did you make traditional thepla?", "reason": "Follow up on saved recipes."}
    )
    la = (await ac.post("/api/v1/learning/generate", headers=auth("yash"), json={"circleId": cid, "targetMemberId": "grandma"})).json()
    done = (
        await ac.post(
            f"/api/v1/learning/{la['id']}/complete",
            headers=auth("yash"),
            data={"answerText": "Methi leaves with jaggery and curd.", "saveAsMemory": "true"},
        )
    ).json()
    assert done["status"] == "completed"
    assert done["savedMemoryId"]

    # 4) Family Connection Score reflects genuine recorded activities + presets exist.
    score = (await ac.get(f"/api/v1/connection/score?circleId={cid}", headers=auth("yash"))).json()
    assert score["score"] > 0
    assert score["metrics"]["activitiesCompleted"] >= 1
    assert score["metrics"]["chainsForwarded"] >= 1
    presets = (await ac.get(f"/api/v1/circles/{cid}/challenge-presets", headers=auth("yash"))).json()
    assert len(presets) == 6

import json

from app.api.v1.conversations import get_relay_chat, get_relay_decisions
from app.api.v1.quests import get_quest_chat, get_quest_decisions, get_quest_stt
from app.api.v1.three_generations import get_tg_chat, get_tg_stt, get_tg_translator, get_tg_tts
from app.services.sarvam.chat import ChatResult
from app.services.sarvam.decisions import DecisionResult
from app.services.sarvam.speech_to_text import TranscriptResult
from app.services.sarvam.text_to_speech import TtsResult
from app.services.sarvam.translation import TranslationResult
from tests.conftest import auth


class FakeChat:
    def __init__(self, payload: dict):
        self.payload = payload

    async def generate(self, **_kwargs):
        return ChatResult(
            text=json.dumps(self.payload),
            model_id="sarvam-105b",
            input_tokens=40,
            output_tokens=50,
            latency_ms=120,
        )


class FakeDecisions:
    async def score_choices(self, *, choices, **_kwargs):
        return DecisionResult(label=choices[0], scores={c: 1.0 / len(choices) for c in choices}, model_id="sarvam-prism", latency_ms=80)


class FakeStt:
    async def transcribe(self, _audio_bytes, **_kwargs):
        return TranscriptResult(text="Namaskara, Deepavali nanna ishta habba!", language_code="kn-IN", model_id="saaras:v4", latency_ms=150)


class FakeTranslator:
    async def translate(self, text, *, source_language, target_language, style="natural"):
        return TranslationResult(
            translated_text=f"[{target_language}] Hello, Deepavali is my favourite festival!",
            model_id="sarvam-translate:v1",
            mode="formal",
            latency_ms=100,
        )


class FakeTts:
    async def synthesize(self, text, *, target_language, speaker=None):
        return TtsResult(
            audio_bytes=b"RIFFfakewavbytes",
            content_type="audio/wav",
            duration_sec=12,
            model_id="bulbul:v4-flash",
            latency_ms=200,
        )


async def _setup_family(ac):
    circle = (await ac.post("/api/v1/circles", headers=auth("yash"), json={"name": "Rao Family"})).json()
    cid = circle["id"]
    for uid, rel, gen, lang in [
        ("grandma", "Grandmother", "grandparent", "kn-IN"),
        ("mother", "Mother", "parent", "hi-IN"),
    ]:
        inv = (await ac.post(f"/api/v1/circles/{cid}/invites", headers=auth("yash"))).json()
        await ac.post(f"/api/v1/invites/{inv['token']}/accept", headers=auth(uid))
        await ac.patch(f"/api/v1/profile", headers=auth(uid), json={"displayName": uid.title(), "preferredSpokenLanguage": lang})
        await ac.patch(
            f"/api/v1/circles/{cid}/members/{uid}/profile",
            headers=auth("yash"),
            json={"relationship": rel, "generationLabel": gen},
        )
    return cid


async def test_conversation_relay_followups_pass_reactions_and_filters(client):
    ac, app = client
    cid = await _setup_family(ac)

    conv = (
        await ac.post(
            f"/api/v1/circles/{cid}/conversations",
            headers=auth("yash"),
            json={"title": "Festival memories", "conversationType": "relay"},
        )
    ).json()
    msg = (
        await ac.post(
            f"/api/v1/conversations/{conv['id']}/messages/text",
            headers=auth("grandma"),
            json={"text": "We used to celebrate Deepavali in our village together."},
        )
    ).json()

    # Reactions toggle idempotently.
    r1 = (await ac.post(f"/api/v1/messages/{msg['id']}/reactions", headers=auth("yash"), json={"reaction": "❤️"})).json()
    assert r1[0]["emoji"] == "❤️" and r1[0]["count"] == 1 and r1[0]["reactedByMe"] is True
    r2 = (await ac.post(f"/api/v1/messages/{msg['id']}/reactions", headers=auth("yash"), json={"reaction": "❤️"})).json()
    assert r2 == []

    # Contextual follow-ups via Sarvam 105B + Prism.
    app.dependency_overrides[get_relay_chat] = lambda: FakeChat(
        {"questions": ["What was your favourite sweet during Deepavali?", "Who lit the first lamp?"]}
    )
    app.dependency_overrides[get_relay_decisions] = lambda: FakeDecisions()
    fu = (await ac.post(f"/api/v1/conversations/{conv['id']}/follow-ups", headers=auth("yash"))).json()
    assert len(fu["suggestions"]) == 2
    assert fu["rankedBy"] == "sarvam-prism"

    # Pass the Conversation suggests Mother and adds only on explicit user approval.
    app.dependency_overrides[get_relay_chat] = lambda: FakeChat(
        {"memberId": "mother", "reason": "Mother may remember village festival recipes.", "inviteNote": "Join our Deepavali chat!"}
    )
    ps = (await ac.post(f"/api/v1/conversations/{conv['id']}/pass-suggestion", headers=auth("yash"))).json()
    assert ps["suggestedMemberId"] == "mother"
    added = (
        await ac.post(
            f"/api/v1/conversations/{conv['id']}/participants",
            headers=auth("yash"),
            json={"userId": "mother"},
        )
    ).json()
    assert "mother" in added["memberIds"]

    # Filters work (unanswered, grandparents) and non-members are blocked.
    assert (await ac.get(f"/api/v1/circles/{cid}/conversations?filter=unanswered", headers=auth("yash"))).status_code == 200
    assert (await ac.get(f"/api/v1/circles/{cid}/conversations", headers=auth("stranger"))).status_code == 403


async def test_family_quests_generate_respond_no_double_reward_and_bridge(client):
    ac, app = client
    cid = await _setup_family(ac)

    app.dependency_overrides[get_quest_chat] = lambda: FakeChat(
        {
            "title": "Ask about a favourite childhood festival",
            "description": "Record a short story about celebrating festivals growing up.",
            "instructions": ["Send a voice note.", "Listen together.", "Ask one follow-up."],
        }
    )
    app.dependency_overrides[get_quest_decisions] = lambda: FakeDecisions()
    app.dependency_overrides[get_quest_stt] = lambda: FakeStt()

    q = (
        await ac.post(
            f"/api/v1/circles/{cid}/quests/generate",
            headers=auth("yash"),
            json={"questType": "daily", "difficulty": "medium"},
        )
    ).json()
    assert q["aiGenerated"] is True
    assert q["pointsReward"] == 25

    # First submission completes & awards points once.
    u1 = (
        await ac.post(
            f"/api/v1/quests/{q['id']}/responses",
            headers=auth("grandma"),
            data={"textResponse": "Deepavali in our village was magical.", "durationSec": "0"},
        )
    ).json()
    assert u1["myStatus"] == "completed"

    # Second voice submission preserves audio + transcript WITHOUT double-awarding points.
    u2 = (
        await ac.post(
            f"/api/v1/quests/{q['id']}/responses",
            headers=auth("grandma"),
            data={"durationSec": "6"},
            files={"audio": ("reply.webm", b"fake-audio", "audio/webm")},
        )
    ).json()
    assert len(u2["responses"]) == 2
    assert u2["responses"][1]["transcript"] == "Namaskara, Deepavali nanna ishta habba!"

    dash = (await ac.get(f"/api/v1/circles/{cid}/quests", headers=auth("yash"))).json()
    assert dash["collectivePoints"] == 25
    assert "First Quest Shared" in dash["badges"]

    # Cross-feature bridge: Quest -> Conversation Relay.
    conv = (await ac.post(f"/api/v1/quests/{q['id']}/start-conversation", headers=auth("yash"))).json()
    assert conv["conversationType"] == "quest"
    assert conv["linkedQuestId"] == q["id"]

    # Cross-family access denied.
    assert (await ac.get(f"/api/v1/circles/{cid}/quests", headers=auth("stranger"))).status_code == 403

    # Regression checks: generationLabel clear, difficulty->points mapping, empty desc seed, rapid text dedup.
    assert (
        await ac.patch(
            f"/api/v1/circles/{cid}/members/grandma/profile",
            headers=auth("yash"),
            json={"generationLabel": None},
        )
    ).status_code == 204
    members = (await ac.get(f"/api/v1/circles/{cid}/members", headers=auth("yash"))).json()
    gm = next(m for m in members if m["id"] == "grandma")
    assert gm["generationLabel"] is None

    cq = (
        await ac.post(
            f"/api/v1/circles/{cid}/quests",
            headers=auth("yash"),
            json={"title": "Easy blank quest", "difficulty": "easy", "questType": "daily"},
        )
    ).json()
    assert cq["pointsReward"] == 15
    dup1 = (
        await ac.post(
            f"/api/v1/quests/{cq['id']}/responses",
            headers=auth("yash"),
            data={"textResponse": "Filter coffee with Amma.", "durationSec": "0"},
        )
    ).json()
    dup2 = (
        await ac.post(
            f"/api/v1/quests/{cq['id']}/responses",
            headers=auth("yash"),
            data={"textResponse": "Filter coffee with Amma.", "durationSec": "0"},
        )
    ).json()
    assert len(dup1["responses"]) == 1 and len(dup2["responses"]) == 1

    qc = (await ac.post(f"/api/v1/quests/{cq['id']}/start-conversation", headers=auth("yash"))).json()
    qmsgs = (await ac.get(f"/api/v1/conversations/{qc['id']}/messages", headers=auth("yash"))).json()
    assert qmsgs[0]["textBody"] == "[Family Quest] Easy blank quest"


async def test_three_generations_multilingual_compare_roundtable_and_next_quest(client):
    ac, app = client
    cid = await _setup_family(ac)

    app.dependency_overrides[get_tg_stt] = lambda: FakeStt()
    app.dependency_overrides[get_tg_translator] = lambda: FakeTranslator()
    app.dependency_overrides[get_tg_tts] = lambda: FakeTts()

    act = (
        await ac.post(
            f"/api/v1/circles/{cid}/three-generations",
            headers=auth("yash"),
            json={"question": "What is your favourite festival memory?", "category": "festivals_celebrations"},
        )
    ).json()
    aid = act["id"]

    # Grandma submits voice note (Kannada), Yash submits text (English).
    await ac.post(
        f"/api/v1/three-generations/{aid}/responses",
        headers=auth("grandma"),
        data={"durationSec": "7", "languageCode": "kn-IN"},
        files={"audio": ("g.webm", b"audio-kn", "audio/webm")},
    )
    await ac.post(
        f"/api/v1/three-generations/{aid}/responses",
        headers=auth("yash"),
        data={"responseText": "Lighting diyas with cousins every evening.", "languageCode": "en-IN"},
    )

    detail = (await ac.get(f"/api/v1/three-generations/{aid}", headers=auth("yash"))).json()
    assert len(detail["responses"]) == 2
    kn_resp = next(r for r in detail["responses"] if r["userId"] == "grandma")
    assert kn_resp["translatedText"] and "[en-IN]" in kn_resp["translatedText"]

    # Perspective comparison grounded in actual responses.
    app.dependency_overrides[get_tg_chat] = lambda: FakeChat(
        {
            "sharedThemes": ["Both treasure Deepavali memories with family."],
            "differences": ["Grandma highlighted village celebrations; Yash highlighted lighting diyas with cousins."],
            "highlights": ["Deepavali brought both generations together."],
            "summary": "Both shared warm Deepavali memories centered on family time.",
            "suggestedFollowupQuestion": "Which festival snack reminds you most of home?",
        }
    )
    compared = (await ac.post(f"/api/v1/three-generations/{aid}/compare", headers=auth("yash"))).json()
    assert compared["comparison"]["sharedThemes"]
    assert compared["status"] == "compared"

    # Family Roundtable generates clearly labelled AI narrator script + Bulbul audio.
    app.dependency_overrides[get_tg_chat] = lambda: FakeChat(
        {
            "title": "Our Deepavali Roundtable",
            "script": "This is BaatLoop's AI narrator. Today we heard two memories of Deepavali...",
            "nextQuestSuggestion": "Share a photo or recipe of your favourite Deepavali sweet.",
        }
    )
    rt_act = (await ac.post(f"/api/v1/three-generations/{aid}/roundtable", headers=auth("yash"))).json()
    assert rt_act["roundtable"]["status"] == "ready"
    assert "AI narrator" in rt_act["roundtable"]["script"]
    assert rt_act["roundtable"]["narrationAudioUrl"]

    # Cross-feature loop: Roundtable -> next Family Quest + Conversation Relay.
    nq = (await ac.post(f"/api/v1/three-generations/{aid}/next-quest", headers=auth("yash"))).json()
    assert nq["sourceActivityId"] == aid
    assert "Deepavali sweet" in nq["title"]

    conv = (await ac.post(f"/api/v1/three-generations/{aid}/continue-conversation", headers=auth("yash"))).json()
    assert conv["conversationType"] == "three_generations"
    assert conv["linkedActivityId"] == aid

    # Unauthorized stranger blocked.
    assert (await ac.get(f"/api/v1/three-generations/{aid}", headers=auth("stranger"))).status_code == 403


def test_tts_chunking_and_json_fence_helpers():
    import io
    import wave

    from app.services.sarvam.chat import strip_json_fence
    from app.services.sarvam.text_to_speech import _concat_wav_bytes, _split_tts_chunks

    # Prose-wrapped JSON extracts cleanly.
    assert json.loads(strip_json_fence('Here you go:\n```json\n{"ok": true}\n```')) == {"ok": True}
    assert json.loads(strip_json_fence('Result: {"questions": ["Hi?"]} thanks')) == {"questions": ["Hi?"]}

    # Long Roundtable script splits cleanly under 480 chars per Bulbul v4 Flash chunk.
    long_text = (
        "This is BaatLoop's AI narrator. "
        + " ".join([f"Sentence number {i} shares a warm family memory from Mysuru." for i in range(1, 16)])
    )
    chunks = _split_tts_chunks(long_text, max_chars=480)
    assert len(chunks) >= 2
    assert all(len(c) <= 480 for c in chunks)

    # WAV stitching produces one valid playable PCM stream containing all frames.
    def make_wav(samples: bytes) -> bytes:
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(8000)
            w.writeframes(samples)
        return buf.getvalue()

    combined = _concat_wav_bytes([make_wav(b"\x00\x01" * 100), make_wav(b"\x02\x03" * 150)])
    with wave.open(io.BytesIO(combined), "rb") as r:
        assert r.getnframes() == 250

"""Regression tests for Batch 5: chat action confirm, quests, 7-day challenge, three generations, and DOCX parsing."""

import io
import zipfile
from datetime import date, timedelta

import pytest

from app.api.v1.three_generations import get_tg_chat
from app.core.errors import ProviderError
from app.db.session import get_session_factory
from app.models.entities import ChatMessage
from app.services.sarvam.chat import ChatResult
from app.services.sarvam.document_ai import DocumentAIService


class _FakeChat:
    async def generate(self, *, model_id: str, messages: list[dict], max_tokens: int = 500) -> ChatResult:
        return ChatResult(
            text=(
                '{"sharedThemes": ["Warm rainy-day snacks"], "differences": ["Khichdi vs bhaji"], '
                '"highlights": ["Comfort food"], "summary": "Both love warm rainy-day food.", '
                '"suggestedFollowupQuestion": "Who made it best?"}'
            ),
            model_id=model_id,
            input_tokens=10,
            output_tokens=20,
            latency_ms=5,
        )


def _h(uid: str) -> dict[str, str]:
    return {"Authorization": f"Bearer dev:{uid}"}


async def _setup_family(ac, owner: str, member: str, extra: str | None = None) -> str:
    circle = (await ac.post("/api/v1/circles", json={"name": f"B5-{owner}"}, headers=_h(owner))).json()
    cid = circle["id"]
    inv = (await ac.post(f"/api/v1/circles/{cid}/invites", headers=_h(owner))).json()
    await ac.post(f"/api/v1/invites/{inv['token']}/accept", headers=_h(member))
    if extra:
        await ac.post(f"/api/v1/invites/{inv['token']}/accept", headers=_h(extra))
    return cid


@pytest.mark.asyncio
async def test_chat_action_double_confirm_and_whitelist(client) -> None:
    ac, app = client
    cid = await _setup_family(ac, "ch_owner", "ch_mem")
    sess = (await ac.post("/api/v1/chat/sessions", json={"circleId": cid}, headers=_h("ch_owner"))).json()
    sid = sess["id"]

    # Seed an assistant message with a pending action preview containing an off-list category & questType.
    async with get_session_factory()() as db:
        msg = ChatMessage(
            session_id=sid,
            role="assistant",
            content="Here is a quest preview.",
            response_metadata={
                "evidenceStatus": "action_preview",
                "suggestedActions": [
                    {
                        "actionId": "act-1",
                        "actionType": "create_family_quest",
                        "title": "Evening Story",
                        "summary": "Share a story.",
                        "status": "pending",
                        "payload": {
                            "title": "Evening Story",
                            "description": "Tell one childhood story.",
                            "category": "not_a_real_category",
                            "questType": "invalid_type",
                            "difficulty": "ultra_hard",
                        },
                    }
                ]
            },
        )
        db.add(msg)
        await db.commit()
        await db.refresh(msg)
        msg_id = msg.id

    r1 = await ac.post(
        "/api/v1/chat/actions/confirm",
        json={
            "circleId": cid,
            "actionType": "create_family_quest",
            "messageId": msg_id,
            "actionId": "act-1",
            "payload": {
                "title": "Evening Story",
                "description": "Tell one childhood story.",
                "category": "not_a_real_category",
                "questType": "invalid_type",
                "difficulty": "ultra_hard",
            },
        },
        headers=_h("ch_owner"),
    )
    assert r1.status_code == 201, r1.text

    # Confirming the same action again returns 409 Conflict (A8).
    r2 = await ac.post(
        "/api/v1/chat/actions/confirm",
        json={
            "circleId": cid,
            "actionType": "create_family_quest",
            "messageId": msg_id,
            "actionId": "act-1",
            "payload": {"title": "Evening Story"},
        },
        headers=_h("ch_owner"),
    )
    assert r2.status_code == 409

    # Dismissing an already-approved action also returns 409 Conflict (A9).
    r3 = await ac.post(
        "/api/v1/chat/actions/dismiss",
        json={"messageId": msg_id, "actionId": "act-1"},
        headers=_h("ch_owner"),
    )
    assert r3.status_code == 409

    # Whitelisted quest values persisted safely (A10-A13).
    dash = (await ac.get(f"/api/v1/circles/{cid}/quests", headers=_h("ch_owner"))).json()
    created_q = next(q for q in dash["quests"] if q["id"] == r1.json()["createdId"])
    assert created_q["category"] in {
        "childhood_stories",
        "family_traditions",
        "daily_connection",
        "generational_learning",
        "family_trivia",
        "creativity_activities",
    }
    assert created_q["questType"] in {"daily", "weekly", "group", "individual"}
    assert created_q["difficulty"] in {"easy", "medium", "deep"}


@pytest.mark.asyncio
async def test_quests_points_duedate_group_and_relay_dedup(client) -> None:
    ac, _ = client
    cid = await _setup_family(ac, "q_owner", "q_mem")

    # Client pointsReward ignored -> derived from difficulty=easy (15) (Q4).
    q_res = await ac.post(
        f"/api/v1/circles/{cid}/quests",
        json={
            "title": "Share chai memory",
            "description": "Talk about evening tea.",
            "category": "daily_connection",
            "questType": "group",
            "difficulty": "easy",
            "pointsReward": 150,
            "dueDate": (date.today() + timedelta(days=2)).isoformat(),
        },
        headers=_h("q_owner"),
    )
    assert q_res.status_code == 201, q_res.text
    q = q_res.json()
    assert q["pointsReward"] == 15

    # Past due date rejected (Q5).
    bad_due = await ac.post(
        f"/api/v1/circles/{cid}/quests",
        json={
            "title": "Expired quest",
            "description": "Past date.",
            "category": "daily_connection",
            "questType": "daily",
            "difficulty": "easy",
            "dueDate": (date.today() - timedelta(days=1)).isoformat(),
        },
        headers=_h("q_owner"),
    )
    assert bad_due.status_code in (400, 422)

    # Too-short text response rejected (Q2).
    too_short = await ac.post(
        f"/api/v1/quests/{q['id']}/responses",
        data={"textResponse": "ok"},
        headers=_h("q_owner"),
    )
    assert too_short.status_code in (400, 422)

    # First participant keeps group quest active; second completes it (Q7).
    r_one = await ac.post(
        f"/api/v1/quests/{q['id']}/responses",
        data={"textResponse": "Monsoon pakoras with masala chai."},
        headers=_h("q_owner"),
    )
    assert r_one.status_code == 201
    assert r_one.json()["status"] == "active"

    r_two = await ac.post(
        f"/api/v1/quests/{q['id']}/responses",
        data={"textResponse": "Ginger tea on Sunday mornings."},
        headers=_h("q_mem"),
    )
    assert r_two.status_code == 201
    assert r_two.json()["status"] == "completed"

    # Call challenge without a real completed 2+ person CallRoom is rejected (Q2/Q-U5).
    call_q = (
        await ac.post(
            f"/api/v1/circles/{cid}/quests",
            json={
                "title": "5-Minute Connect",
                "description": "Call one family member.",
                "category": "daily_connection",
                "questType": "daily",
                "difficulty": "easy",
                "challengeKind": "call_challenge",
                "objectiveType": "call",
            },
            headers=_h("q_owner"),
        )
    ).json()
    no_call = await ac.post(
        f"/api/v1/quests/{call_q['id']}/responses",
        data={"textResponse": "Claiming I called without calling."},
        headers=_h("q_owner"),
    )
    assert no_call.status_code in (400, 422)

    # Starting conversation relay twice returns the same conversation (Q10).
    c1 = (await ac.post(f"/api/v1/quests/{q['id']}/start-conversation", headers=_h("q_owner"))).json()
    c2 = (await ac.post(f"/api/v1/quests/{q['id']}/start-conversation", headers=_h("q_owner"))).json()
    assert c1["id"] == c2["id"]


@pytest.mark.asyncio
async def test_challenge_sequential_one_per_day_pause_and_personal_restart(client) -> None:
    ac, _ = client
    cid = await _setup_family(ac, "ch7_owner", "ch7_mem")
    enr = (await ac.get(f"/api/v1/challenge?circleId={cid}", headers=_h("ch7_owner"))).json()
    eid = enr["enrolmentId"]

    # Skipping ahead to Day 2 before Day 1 is blocked (H2).
    skip_ahead = await ac.post(f"/api/v1/challenge/{eid}/complete", json={"day": 2}, headers=_h("ch7_owner"))
    assert skip_ahead.status_code in (400, 422)

    # Completing Day 1 works.
    d1 = await ac.post(f"/api/v1/challenge/{eid}/complete", json={"day": 1}, headers=_h("ch7_owner"))
    assert d1.status_code == 200

    # Cannot flip completed Day 1 to skipped (H4).
    flip = await ac.post(f"/api/v1/challenge/{eid}/skip", json={"day": 1}, headers=_h("ch7_owner"))
    assert flip.status_code in (400, 422)

    # Max 1 completed day per calendar date (H1).
    d2_same_day = await ac.post(f"/api/v1/challenge/{eid}/complete", json={"day": 2}, headers=_h("ch7_owner"))
    assert d2_same_day.status_code in (400, 422)

    # Pausing blocks completion (H6).
    p = await ac.patch(f"/api/v1/challenge/{eid}", json={"paused": True}, headers=_h("ch7_owner"))
    assert p.status_code == 200
    assert p.json()["status"] == "paused"
    while_paused = await ac.post(f"/api/v1/challenge/{eid}/complete", json={"day": 1}, headers=_h("ch7_mem"))
    assert while_paused.status_code in (400, 422)

    # Resume and have second member complete Day 1; restarting owner resets ONLY owner (H7).
    await ac.patch(f"/api/v1/challenge/{eid}", json={"paused": False}, headers=_h("ch7_owner"))
    assert (
        await ac.post(f"/api/v1/challenge/{eid}/complete", json={"day": 1}, headers=_h("ch7_mem"))
    ).status_code == 200
    restarted = (await ac.post("/api/v1/challenge", json={"enrolmentId": eid}, headers=_h("ch7_owner"))).json()
    assert restarted["enrolmentId"] == eid
    assert restarted["days"][0]["status"] != "completed"
    mem_state = (await ac.get(f"/api/v1/challenge?circleId={cid}", headers=_h("ch7_mem"))).json()
    assert mem_state["days"][0]["status"] == "completed"


@pytest.mark.asyncio
async def test_three_generations_permissions_dedup_and_delete(client) -> None:
    ac, app = client
    app.dependency_overrides[get_tg_chat] = lambda: _FakeChat()
    cid = await _setup_family(ac, "tg_owner", "tg_inv", "tg_other")
    act = (
        await ac.post(
            f"/api/v1/circles/{cid}/three-generations",
            json={
                "question": "Favourite rainy day food?",
                "category": "childhood_memories",
                "participantUserIds": ["tg_owner", "tg_inv"],
            },
            headers=_h("tg_owner"),
        )
    ).json()
    aid = act["id"]

    # Next quest refused when 0 responses exist (T13).
    assert (await ac.post(f"/api/v1/three-generations/{aid}/next-quest", headers=_h("tg_owner"))).status_code in (
        400,
        422,
    )

    # Uninvited circle member rejected (T4).
    assert (
        await ac.post(
            f"/api/v1/three-generations/{aid}/responses",
            data={"responseText": "Jumping in"},
            headers=_h("tg_other"),
        )
    ).status_code == 403

    # Invited participants submit responses -> compare -> updating response clears stale comparison (T10).
    assert (
        await ac.post(
            f"/api/v1/three-generations/{aid}/responses",
            data={"responseText": "Hot khichdi and ghee."},
            headers=_h("tg_owner"),
        )
    ).status_code == 201
    assert (
        await ac.post(
            f"/api/v1/three-generations/{aid}/responses",
            data={"responseText": "Crispy onion bhaji."},
            headers=_h("tg_inv"),
        )
    ).status_code == 201
    comp = await ac.post(f"/api/v1/three-generations/{aid}/compare", headers=_h("tg_owner"))
    assert comp.status_code == 200
    assert comp.json()["status"] == "compared"
    assert comp.json()["comparison"] is not None

    updated = await ac.post(
        f"/api/v1/three-generations/{aid}/responses",
        data={"responseText": "Actually roasted bhutta with lemon."},
        headers=_h("tg_owner"),
    )
    assert updated.status_code == 201
    assert updated.json()["status"] == "collecting"
    assert updated.json()["comparison"] is None

    # next-quest deduplicates (T11).
    nq1 = (await ac.post(f"/api/v1/three-generations/{aid}/next-quest", headers=_h("tg_owner"))).json()
    nq2 = (await ac.post(f"/api/v1/three-generations/{aid}/next-quest", headers=_h("tg_owner"))).json()
    assert nq1["id"] == nq2["id"]

    # Non-creator non-admin cannot delete; creator can (T14).
    assert (await ac.delete(f"/api/v1/three-generations/{aid}", headers=_h("tg_inv"))).status_code == 403
    assert (await ac.delete(f"/api/v1/three-generations/{aid}", headers=_h("tg_owner"))).status_code == 204


@pytest.mark.asyncio
async def test_docx_extraction_and_legacy_doc_error() -> None:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(
            "word/document.xml",
            (
                '<?xml version="1.0" encoding="UTF-8"?>'
                '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                "<w:body><w:p><w:r><w:t>Grandma recipe: slow-roast cumin.</w:t></w:r></w:p></w:body>"
                "</w:document>"
            ),
        )
    svc = DocumentAIService()
    parsed = await svc.parse_document(
        buf.getvalue(),
        filename="recipe.docx",
        content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert "slow-roast cumin" in parsed.parsed_text

    with pytest.raises(ProviderError):
        await svc.parse_document(b"\xd0\xcf\x11\xe0legacy", filename="old.doc", content_type="application/msword")

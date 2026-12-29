"""Regression tests for Batch 2 security, privacy, role escalation, invite locking, and rate limits."""

import asyncio
import pytest
from httpx import AsyncClient

from app.core.config import get_settings
from app.services.sarvam.client import check_ai_rate_limit, reset_ai_rate_limits
from app.core.errors import AppError


def _h(uid: str) -> dict[str, str]:
    return {"Authorization": f"Bearer dev:{uid}"}


@pytest.mark.asyncio
async def test_private_memory_hidden_from_owner_and_cannot_be_published(client) -> None:
    ac, _ = client
    circle = (await ac.post("/api/v1/circles", json={"name": "Privacy Fam"}, headers=_h("owner_sec"))).json()
    cid = circle["id"]
    inv = (await ac.post(f"/api/v1/circles/{cid}/invites", headers=_h("owner_sec"))).json()
    await ac.post(f"/api/v1/invites/{inv['token']}/accept", headers=_h("dadi_sec"))

    # Dadi saves a private memory.
    mem = (
        await ac.post(
            "/api/v1/memories",
            json={
                "circleId": cid,
                "title": "Secret diary",
                "content": "Private personal note only for Dadi",
                "visibility": "private",
                "approveImmediately": True,
            },
            headers=_h("dadi_sec"),
        )
    ).json()
    mid = mem["id"]

    # Owner CANNOT list, get, search, patch visibility, approve, or delete Dadi's private memory.
    owner_list = (await ac.get(f"/api/v1/memories?circleId={cid}", headers=_h("owner_sec"))).json()
    assert all(m["id"] != mid for m in owner_list)
    assert (await ac.get(f"/api/v1/memories/{mid}", headers=_h("owner_sec"))).status_code == 403
    search = (
        await ac.post("/api/v1/memories/search", json={"circleId": cid, "query": "Secret diary"}, headers=_h("owner_sec"))
    ).json()
    assert all(hit.get("memoryId") != mid for hit in search)
    assert (
        await ac.patch(f"/api/v1/memories/{mid}", json={"visibility": "circle"}, headers=_h("owner_sec"))
    ).status_code == 403
    assert (
        await ac.post(f"/api/v1/memories/{mid}/approve", json={"decision": "reject"}, headers=_h("owner_sec"))
    ).status_code == 403
    assert (await ac.delete(f"/api/v1/memories/{mid}", headers=_h("owner_sec"))).status_code == 403

    # Whitespace-only memory rejected; non-member permittedUserIds rejected with 400.
    assert (
        await ac.post(
            "/api/v1/memories",
            json={"circleId": cid, "title": "   ", "content": "ok text", "visibility": "circle"},
            headers=_h("dadi_sec"),
        )
    ).status_code in (400, 422)
    assert (
        await ac.post(
            "/api/v1/memories",
            json={
                "circleId": cid,
                "title": "Selected note",
                "content": "Only valid members allowed",
                "visibility": "selected",
                "permittedUserIds": ["outsider_not_in_circle"],
            },
            headers=_h("dadi_sec"),
        )
    ).status_code == 400

    # Pending & rejected circle memories hidden from plain member (non-admin, non-contributor).
    await ac.post(f"/api/v1/invites/{inv['token']}/accept", headers=_h("member_sec"))
    pending = (
        await ac.post(
            "/api/v1/memories",
            json={
                "circleId": cid,
                "title": "Pending item",
                "content": "Awaiting review",
                "visibility": "circle",
                "approveImmediately": False,
            },
            headers=_h("owner_sec"),
        )
    ).json()
    member_list = (await ac.get(f"/api/v1/memories?circleId={cid}", headers=_h("member_sec"))).json()
    assert all(m["id"] != pending["id"] for m in member_list)
    await ac.post(f"/api/v1/memories/{pending['id']}/approve", json={"decision": "reject"}, headers=_h("owner_sec"))
    member_list2 = (await ac.get(f"/api/v1/memories?circleId={cid}", headers=_h("member_sec"))).json()
    assert all(m["id"] != pending["id"] for m in member_list2)


@pytest.mark.asyncio
async def test_private_doc_hidden_and_admin_cannot_escalate_or_rejoin_as_admin(client) -> None:
    ac, _ = client
    circle = (await ac.post("/api/v1/circles", json={"name": "Role Fam"}, headers=_h("owner_r"))).json()
    cid = circle["id"]
    inv = (await ac.post(f"/api/v1/circles/{cid}/invites", headers=_h("owner_r"))).json()
    await ac.post(f"/api/v1/invites/{inv['token']}/accept", headers=_h("admin_r"))
    await ac.post(f"/api/v1/invites/{inv['token']}/accept", headers=_h("plain_r"))
    # Owner promotes admin_r to admin.
    assert (
        await ac.patch(f"/api/v1/circles/{cid}/members/admin_r", json={"role": "admin"}, headers=_h("owner_r"))
    ).status_code == 204

    # Admin CANNOT make themself owner or demote owner.
    assert (
        await ac.patch(f"/api/v1/circles/{cid}/members/admin_r", json={"role": "owner"}, headers=_h("admin_r"))
    ).status_code == 403
    assert (
        await ac.patch(f"/api/v1/circles/{cid}/members/owner_r", json={"role": "member"}, headers=_h("admin_r"))
    ).status_code == 403
    assert (
        await ac.delete(f"/api/v1/circles/{cid}/members/owner_r", headers=_h("admin_r"))
    ).status_code == 403

    # Admin creates an invite; owner removes admin; old invite is revoked AND rejoining via another invite returns as member.
    admin_inv = (await ac.post(f"/api/v1/circles/{cid}/invites", headers=_h("admin_r"))).json()
    owner_inv = (await ac.post(f"/api/v1/circles/{cid}/invites", headers=_h("owner_r"))).json()
    assert (
        await ac.delete(f"/api/v1/circles/{cid}/members/admin_r", headers=_h("owner_r"))
    ).status_code == 204
    assert (
        await ac.post(f"/api/v1/invites/{admin_inv['token']}/accept", headers=_h("admin_r"))
    ).status_code == 400
    rejoined = (
        await ac.post(f"/api/v1/invites/{owner_inv['token']}/accept", headers=_h("admin_r"))
    ).json()
    assert rejoined["role"] == "member"

    # Plain member can leave the circle; last owner cannot leave.
    assert (
        await ac.delete(f"/api/v1/circles/{cid}/members/plain_r", headers=_h("plain_r"))
    ).status_code == 204
    assert (
        await ac.delete(f"/api/v1/circles/{cid}/members/owner_r", headers=_h("owner_r"))
    ).status_code == 403


@pytest.mark.asyncio
async def test_invite_max_uses_atomic_and_dev_restricted_and_otp_lockout(client) -> None:
    ac, _ = client
    circle = (await ac.post("/api/v1/circles", json={"name": "Cap Fam"}, headers=_h("owner_c"))).json()
    cid = circle["id"]
    inv = (await ac.post(f"/api/v1/circles/{cid}/invites", headers=_h("owner_c"))).json()

    # 8 simultaneous joins on a 5-use invite must let at most 5 succeed.
    res = await asyncio.gather(
        *[ac.post(f"/api/v1/invites/{inv['token']}/accept", headers=_h(f"joiner_{i}")) for i in range(8)]
    )
    ok_count = sum(1 for r in res if r.status_code == 200)
    assert ok_count == 5

    # Ordinary circle owner CANNOT access /dev/model-lab endpoints.
    assert (await ac.get("/api/v1/dev/models", headers=_h("owner_c"))).status_code == 403
    assert (await ac.get("/api/v1/dev/usage", headers=_h("owner_c"))).status_code == 403

    # Blank / control-character circle name returns 422, not 500.
    assert (await ac.post("/api/v1/circles", json={"name": "   "}, headers=_h("owner_c"))).status_code == 422
    assert (await ac.post("/api/v1/circles", json={"name": "Bad\x00Name"}, headers=_h("owner_c"))).status_code == 422

    # Phone verification locks out after 5 wrong OTP attempts.
    await ac.post("/api/v1/voice-calls/phone", json={"phone": "+919876543210"}, headers=_h("otp_user"))
    for _ in range(4):
        r = await ac.post("/api/v1/voice-calls/phone/verify", json={"code": "000000"}, headers=_h("otp_user"))
        assert r.status_code == 400
        assert "Invalid" in r.json()["error"]["message"]
    fifth = await ac.post("/api/v1/voice-calls/phone/verify", json={"code": "000000"}, headers=_h("otp_user"))
    assert fifth.status_code == 400
    assert "Too many" in fifth.json()["error"]["message"]
    sixth = await ac.post("/api/v1/voice-calls/phone/verify", json={"code": "000000"}, headers=_h("otp_user"))
    assert sixth.status_code == 400
    assert "Register your phone number first" in sixth.json()["error"]["message"]

    # AI rate limiter enforces per-user rolling limit.
    reset_ai_rate_limits()
    cfg = get_settings()
    for _ in range(cfg.ai_rate_limit_per_user_per_minute):
        check_ai_rate_limit(cfg, user_id="rate_u", circle_id="rate_c")
    with pytest.raises(AppError) as exc_info:
        check_ai_rate_limit(cfg, user_id="rate_u", circle_id="rate_c")
    assert exc_info.value.status_code == 429
    reset_ai_rate_limits()


@pytest.mark.asyncio
async def test_private_document_and_learning_validation(client) -> None:
    ac, _ = client
    circle = (await ac.post("/api/v1/circles", json={"name": "Doc Fam"}, headers=_h("owner_d"))).json()
    cid = circle["id"]
    inv = (await ac.post(f"/api/v1/circles/{cid}/invites", headers=_h("owner_d"))).json()
    await ac.post(f"/api/v1/invites/{inv['token']}/accept", headers=_h("member_d"))

    up = await ac.post(
        "/api/v1/documents",
        data={"circleId": cid, "visibility": "private"},
        files={"file": ("secret.txt", b"Private recipe notes", "text/plain")},
        headers=_h("member_d"),
    )
    assert up.status_code == 201
    doc_id = up.json()["id"]

    # Owner cannot view, edit, or delete member's private document.
    owner_docs = (await ac.get(f"/api/v1/documents?circleId={cid}", headers=_h("owner_d"))).json()
    assert all(d["id"] != doc_id for d in owner_docs)
    assert (await ac.get(f"/api/v1/documents/{doc_id}", headers=_h("owner_d"))).status_code == 403
    assert (
        await ac.patch(
            f"/api/v1/documents/{doc_id}",
            json={"eventName": "Hack", "date": "", "time": "", "location": ""},
            headers=_h("owner_d"),
        )
    ).status_code == 403
    assert (await ac.delete(f"/api/v1/documents/{doc_id}", headers=_h("owner_d"))).status_code == 403

    # Outsider targetMemberId rejected on Ask Grandma generate.
    assert (
        await ac.post(
            "/api/v1/learning/generate",
            json={"circleId": cid, "targetMemberId": "outsider_xyz"},
            headers=_h("owner_d"),
        )
    ).status_code == 400

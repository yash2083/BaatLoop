from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.db.session import get_session_factory
from app.models.entities import FamilyInvite
from tests.conftest import auth


async def test_health_and_unauth_blocked(client):
    ac, _ = client
    res = await ac.get("/api/v1/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"

    unauth = await ac.get("/api/v1/circles")
    assert unauth.status_code == 401


async def test_circle_invite_hash_and_access_control(client):
    ac, _ = client

    # Alice creates a circle and updates her preferred spoken language.
    prof = await ac.patch(
        "/api/v1/profile",
        headers=auth("alice"),
        json={"displayName": "Alice", "preferredSpokenLanguage": "kn-IN"},
    )
    assert prof.status_code == 200
    assert prof.json()["preferredSpokenLanguage"] == "kn-IN"

    created = await ac.post("/api/v1/circles", headers=auth("alice"), json={"name": "The Rao Family"})
    assert created.status_code == 201
    circle_id = created.json()["id"]

    # Non-member Eve is blocked from reading the circle, members, or conversations.
    assert (await ac.get(f"/api/v1/circles/{circle_id}", headers=auth("eve"))).status_code == 403
    assert (await ac.get(f"/api/v1/circles/{circle_id}/members", headers=auth("eve"))).status_code == 403

    # Alice creates an invite — raw token must NEVER be persisted in the database.
    inv_res = await ac.post(f"/api/v1/circles/{circle_id}/invites", headers=auth("alice"))
    assert inv_res.status_code == 201
    raw_token = inv_res.json()["token"]
    inv_id = inv_res.json()["id"]

    async with get_session_factory()() as db:
        row = (await db.execute(select(FamilyInvite).where(FamilyInvite.id == inv_id))).scalar_one()
        assert raw_token not in row.token_hash
        assert raw_token != row.token_hint

    # Public preview works for valid invite.
    preview = await ac.get(f"/api/v1/invites/{raw_token}")
    assert preview.status_code == 200
    assert preview.json()["valid"] is True
    assert preview.json()["circleName"] == "The Rao Family"

    # Bob accepts twice — duplicate membership is prevented.
    join1 = await ac.post(f"/api/v1/invites/{raw_token}/accept", headers=auth("bob"))
    assert join1.status_code == 200
    join2 = await ac.post(f"/api/v1/invites/{raw_token}/accept", headers=auth("bob"))
    assert join2.status_code == 200
    members = (await ac.get(f"/api/v1/circles/{circle_id}/members", headers=auth("alice"))).json()
    assert len(members) == 2

    # Admin revokes Bob — Bob immediately loses access.
    rem = await ac.delete(f"/api/v1/circles/{circle_id}/members/bob", headers=auth("alice"))
    assert rem.status_code == 204
    assert (await ac.get(f"/api/v1/circles/{circle_id}", headers=auth("bob"))).status_code == 403

    # Revoked invite cannot be accepted.
    await ac.delete(f"/api/v1/circles/{circle_id}/invites/{inv_id}", headers=auth("alice"))
    assert (await ac.post(f"/api/v1/invites/{raw_token}/accept", headers=auth("charlie"))).status_code == 400

    # Expired invite cannot be accepted.
    inv2 = (await ac.post(f"/api/v1/circles/{circle_id}/invites", headers=auth("alice"))).json()
    async with get_session_factory()() as db:
        row2 = (await db.execute(select(FamilyInvite).where(FamilyInvite.id == inv2["id"]))).scalar_one()
        row2.expires_at = datetime.now(timezone.utc) - timedelta(hours=1)
        await db.commit()
    assert (await ac.post(f"/api/v1/invites/{inv2['token']}/accept", headers=auth("charlie"))).status_code == 400

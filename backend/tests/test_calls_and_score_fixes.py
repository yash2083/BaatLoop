"""Regression tests for Batch 3: Call room safety, state rules, scheduling, score, and Ask Grandma."""

from datetime import datetime, timedelta, timezone

import pytest

from tests.conftest import auth


@pytest.mark.asyncio
async def test_wrong_person_call_reuse_fixed_and_private_call_isolation(client) -> None:
    ac, _ = client
    circle = (await ac.post("/api/v1/circles", json={"name": "Call Fam"}, headers=auth("host"))).json()
    cid = circle["id"]
    inv = (await ac.post(f"/api/v1/circles/{cid}/invites", headers=auth("host"))).json()["token"]
    await ac.post(f"/api/v1/invites/{inv}/accept", headers=auth("dadi"))
    await ac.post(f"/api/v1/invites/{inv}/accept", headers=auth("ravi"))

    # Ring Dadi (audio), then immediately call Ravi (video): MUST create a new room and cancel Dadi's!
    r1 = (
        await ac.post(
            "/api/v1/calls/rooms",
            headers=auth("host"),
            json={"circleId": cid, "title": "Call Dadi", "callType": "audio", "participantUserIds": ["dadi"]},
        )
    ).json()
    r2 = (
        await ac.post(
            "/api/v1/calls/rooms",
            headers=auth("host"),
            json={"circleId": cid, "title": "Call Ravi", "callType": "video", "participantUserIds": ["ravi"]},
        )
    ).json()
    assert r1["id"] != r2["id"]
    r1_after = (await ac.get(f"/api/v1/calls/rooms/{r1['id']}", headers=auth("host"))).json()
    assert r1_after["status"] == "cancelled"

    # Dadi (uninvited to Ravi's 1:1 call) CANNOT read it or write its post-call note.
    assert (await ac.get(f"/api/v1/calls/rooms/{r2['id']}", headers=auth("dadi"))).status_code == 403
    assert (
        await ac.post(
            f"/api/v1/calls/rooms/{r2['id']}/post-call-note",
            headers=auth("dadi"),
            json={"note": "Sneaky overwrite", "proposeMemory": False},
        )
    ).status_code == 403

    # Past schedule date rejected.
    past = (datetime.now(timezone.utc) - timedelta(days=365)).isoformat()
    assert (
        await ac.post(
            "/api/v1/calls/rooms",
            headers=auth("host"),
            json={"circleId": cid, "title": "Old", "callType": "audio", "scheduledFor": past},
        )
    ).status_code == 400

    # Caller leaving a ringing call cancels it; token/accept refused on finished rooms.
    assert (await ac.post(f"/api/v1/calls/rooms/{r2['id']}/respond", headers=auth("host"), json={"action": "leave"})).json()["status"] == "cancelled"
    assert (await ac.post(f"/api/v1/calls/rooms/{r2['id']}/token", headers=auth("ravi"))).status_code == 409
    assert (await ac.post(f"/api/v1/calls/rooms/{r2['id']}/respond", headers=auth("ravi"), json={"action": "accept"})).status_code == 409


@pytest.mark.asyncio
async def test_group_end_host_only_score_counts_real_calls_and_note_dedup(client) -> None:
    ac, _ = client
    circle = (await ac.post("/api/v1/circles", json={"name": "Score Fam"}, headers=auth("host_s"))).json()
    cid = circle["id"]
    inv = (await ac.post(f"/api/v1/circles/{cid}/invites", headers=auth("host_s"))).json()["token"]
    await ac.post(f"/api/v1/invites/{inv}/accept", headers=auth("mom_s"))
    await ac.post(f"/api/v1/invites/{inv}/accept", headers=auth("son_s"))

    # Solo ringing call ended without anyone joining -> 0 completed calls, 0 score!
    solo = (
        await ac.post(
            "/api/v1/calls/rooms",
            headers=auth("host_s"),
            json={"circleId": cid, "title": "Solo", "callType": "audio", "participantUserIds": ["mom_s"]},
        )
    ).json()
    await ac.post(f"/api/v1/calls/rooms/{solo['id']}/respond", headers=auth("host_s"), json={"action": "end"})
    score0 = (await ac.get(f"/api/v1/connection/score?circleId={cid}", headers=auth("host_s"))).json()
    assert score0["metrics"]["completedCalls"] == 0
    assert not any(m["key"] == "first_call" and m["achieved"] for m in score0["milestones"])

    # Group call: non-host CANNOT end for everyone; both mom and son join; host ends -> 1 call, 3 active members!
    grp = (
        await ac.post(
            "/api/v1/calls/rooms",
            headers=auth("host_s"),
            json={"circleId": cid, "title": "Sunday Hour", "callType": "group", "participantUserIds": ["mom_s", "son_s"]},
        )
    ).json()
    assert (await ac.post(f"/api/v1/calls/rooms/{grp['id']}/respond", headers=auth("mom_s"), json={"action": "join"})).status_code == 200
    assert (await ac.post(f"/api/v1/calls/rooms/{grp['id']}/respond", headers=auth("son_s"), json={"action": "join"})).status_code == 200
    assert (await ac.post(f"/api/v1/calls/rooms/{grp['id']}/respond", headers=auth("mom_s"), json={"action": "end"})).status_code == 403
    ended1 = (await ac.post(f"/api/v1/calls/rooms/{grp['id']}/respond", headers=auth("host_s"), json={"action": "end"})).json()
    # Calling end a second time keeps duration stable.
    ended2 = (await ac.post(f"/api/v1/calls/rooms/{grp['id']}/respond", headers=auth("host_s"), json={"action": "end"})).json()
    assert ended1["durationSeconds"] == ended2["durationSeconds"]

    score1 = (await ac.get(f"/api/v1/connection/score?circleId={cid}", headers=auth("host_s"))).json()
    assert score1["metrics"]["completedCalls"] == 1
    assert score1["metrics"]["membersParticipated"] == 3
    assert any(m["key"] == "first_call" and m["achieved"] for m in score1["milestones"])

    # Editing post-call note updates existing pending memory instead of creating a duplicate.
    n1 = (
        await ac.post(
            f"/api/v1/calls/rooms/{grp['id']}/post-call-note",
            headers=auth("host_s"),
            json={"note": "First draft note", "proposeMemory": True},
        )
    ).json()
    n2 = (
        await ac.post(
            f"/api/v1/calls/rooms/{grp['id']}/post-call-note",
            headers=auth("host_s"),
            json={"note": "Updated note text", "proposeMemory": True},
        )
    ).json()
    assert n1["proposedMemoryId"] == n2["proposedMemoryId"]

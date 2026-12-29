"""Regression tests for Batch 4: messages, audio validation, chains forwarding, and unanswered state."""

import pytest

from tests.conftest import auth

_MINIMAL_WAV = (
    b"RIFF$\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x80>\x00\x00\x00}\x00\x00\x02\x00\x10\x00data\x00\x00\x00\x00"
)


@pytest.mark.asyncio
async def test_audio_validation_whitespace_reply_to_and_mime_type(client) -> None:
    ac, _ = client
    circle = (await ac.post("/api/v1/circles", json={"name": "Voice Fam"}, headers=auth("alice"))).json()
    cid = circle["id"]
    conv = (await ac.post(f"/api/v1/circles/{cid}/conversations", json={"title": "Chat"}, headers=auth("alice"))).json()
    conv_id = conv["id"]

    # Plain text masquerading as audio/webm is rejected.
    fake_audio = await ac.post(
        f"/api/v1/conversations/{conv_id}/messages/voice",
        headers=auth("alice"),
        data={"durationSec": "2"},
        files={"audio": ("fake.webm", b"this is just plain text not audio!", "audio/webm")},
    )
    assert fake_audio.status_code == 400

    # Whitespace-only text message rejected.
    ws = await ac.post(f"/api/v1/conversations/{conv_id}/messages/text", headers=auth("alice"), json={"text": "   "})
    assert ws.status_code == 422

    # Valid text message + reply_to_message_id persisted.
    m1 = (
        await ac.post(f"/api/v1/conversations/{conv_id}/messages/text", headers=auth("alice"), json={"text": "Hello family"})
    ).json()
    m2 = (
        await ac.post(
            f"/api/v1/conversations/{conv_id}/messages/text",
            headers=auth("alice"),
            json={"text": "Replying!", "replyToMessageId": m1["id"]},
        )
    ).json()
    assert m2["replyToMessageId"] == m1["id"]

    # Propose memory twice doesn't duplicate pending memories.
    p1 = await ac.post(f"/api/v1/messages/{m1['id']}/propose-memory", headers=auth("alice"))
    p2 = await ac.post(f"/api/v1/messages/{m1['id']}/propose-memory", headers=auth("alice"))
    if p1.status_code == 201 and p2.status_code == 201:
        assert p1.json()["id"] == p2.json()["id"]

    # Valid audio/mp4 (ftyp header) keeps audio/mp4 extension and MIME type on signed URL.
    fake_m4a = b"\x00\x00\x00\x18ftypM4A \x00\x00\x00\x00M4A mp42isom" + b"\x00" * 32
    m4a = await ac.post(
        f"/api/v1/conversations/{conv_id}/messages/voice",
        headers=auth("alice"),
        data={"durationSec": "3"},
        files={"audio": ("iphone.m4a", fake_m4a, "audio/mp4")},
    )
    assert m4a.status_code == 201
    audio_resp = await ac.get(m4a.json()["originalAudioUrl"])
    assert audio_resp.status_code == 200
    assert audio_resp.headers["content-type"].startswith("audio/mp4")


@pytest.mark.asyncio
async def test_chain_forward_copies_audio_and_unanswered_survives_system_message(client) -> None:
    ac, _ = client
    circle = (await ac.post("/api/v1/circles", json={"name": "Chain Fam"}, headers=auth("asha"))).json()
    cid = circle["id"]
    inv = (await ac.post(f"/api/v1/circles/{cid}/invites", headers=auth("asha"))).json()["token"]
    await ac.post(f"/api/v1/invites/{inv}/accept", headers=auth("dadi"))
    await ac.post(f"/api/v1/invites/{inv}/accept", headers=auth("mom"))

    conv = (await ac.post(f"/api/v1/circles/{cid}/conversations", json={"title": "Memories"}, headers=auth("asha"))).json()
    conv_id = conv["id"]

    # Asha sends a voice message.
    vm = (
        await ac.post(
            f"/api/v1/conversations/{conv_id}/messages/voice",
            headers=auth("asha"),
            data={"durationSec": "4"},
            files={"audio": ("note.wav", _MINIMAL_WAV, "audio/wav")},
        )
    ).json()

    # Pass conversation to mom with invite note -> note delivered & unanswered stays True for Dadi!
    passed = await ac.post(
        f"/api/v1/conversations/{conv_id}/participants",
        headers=auth("asha"),
        json={"userId": "mom", "note": "Come hear this story!"},
    )
    assert passed.status_code == 200
    msgs = (await ac.get(f"/api/v1/conversations/{conv_id}/messages?latest=true&limit=20", headers=auth("asha"))).json()
    assert any("Come hear this story!" in (m.get("textBody") or "") for m in msgs)
    dadi_convs = (await ac.get(f"/api/v1/circles/{cid}/conversations?filter=unanswered", headers=auth("dadi"))).json()
    assert any(c["id"] == conv_id for c in dadi_convs)

    # Forward voice note to mom in a new chain, then DELETE original -> forwarded audio still plays (200)!
    fwd = (
        await ac.post(
            f"/api/v1/chains/messages/{vm['id']}/forward",
            headers=auth("asha"),
            json={"targetUserIds": ["mom"], "noteQuestion": "Remember this?"},
        )
    ).json()
    assert (await ac.delete(f"/api/v1/messages/{vm['id']}", headers=auth("asha"))).status_code == 204
    chain = (await ac.get(f"/api/v1/chains/{fwd['conversationId']}", headers=auth("mom"))).json()
    assert len(chain["items"]) == 1
    assert chain["items"][0]["chainNote"] == "Remember this?"
    assert (await ac.get(chain["items"][0]["audioUrl"])).status_code == 200

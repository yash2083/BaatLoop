"""Regression tests for every finding from the independent API verification audit."""

import io
import zipfile

import pytest

from app.core.config import get_settings


def _h(uid: str) -> dict[str, str]:
    return {"Authorization": f"Bearer dev:{uid}"}


async def _circle_with(ac, owner: str, *members: str) -> str:
    cid = (await ac.post("/api/v1/circles", json={"name": f"Aud-{owner}"}, headers=_h(owner))).json()["id"]
    if members:
        inv = (await ac.post(f"/api/v1/circles/{cid}/invites", headers=_h(owner))).json()["token"]
        for m in members:
            await ac.post(f"/api/v1/invites/{inv}/accept", headers=_h(m))
    return cid


@pytest.mark.asyncio
async def test_quest_join_and_response_after_start_conversation(client) -> None:
    """P0 Q-REGRESSION: start-conversation must never break join or responses."""
    ac, _ = client
    cid = await _circle_with(ac, "qa_o", "qa_m")
    q = (
        await ac.post(
            f"/api/v1/circles/{cid}/quests",
            json={
                "title": "Evening tea chat",
                "description": "Talk about chai.",
                "category": "daily_connection",
                "questType": "group",
                "difficulty": "easy",
            },
            headers=_h("qa_o"),
        )
    ).json()
    qid = q["id"]

    conv = await ac.post(f"/api/v1/quests/{qid}/start-conversation", headers=_h("qa_o"))
    assert conv.status_code == 201, conv.text

    joined = await ac.post(f"/api/v1/quests/{qid}/join", headers=_h("qa_m"))
    assert joined.status_code == 200, joined.text
    assert joined.json()["id"] == qid

    # 100k-char quest response rejected (X8).
    huge = await ac.post(f"/api/v1/quests/{qid}/responses", data={"textResponse": "a" * 5000}, headers=_h("qa_m"))
    assert huge.status_code in (400, 422)

    resp = await ac.post(
        f"/api/v1/quests/{qid}/responses",
        data={"textResponse": "Cardamom ginger chai with biscuits."},
        headers=_h("qa_m"),
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["id"] == qid

    # Creator/admin can delete quest (Q12); plain member cannot.
    assert (await ac.delete(f"/api/v1/quests/{qid}", headers=_h("qa_m"))).status_code == 403
    assert (await ac.delete(f"/api/v1/quests/{qid}", headers=_h("qa_o"))).status_code == 204


@pytest.mark.asyncio
async def test_docx_upload_extracts_xml_text_not_zip_bytes(client) -> None:
    """P1 D4/L2: uploaded .docx must parse word/document.xml cleanly."""
    ac, _ = client
    cid = await _circle_with(ac, "doc_o")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(
            "word/document.xml",
            (
                '<?xml version="1.0" encoding="UTF-8"?>'
                '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                "<w:body><w:p><w:r><w:t>Nani roasted jeera slowly on iron tawa.</w:t></w:r></w:p></w:body>"
                "</w:document>"
            ),
        )
    up = await ac.post(
        "/api/v1/documents",
        data={"circleId": cid},
        files={
            "file": (
                "recipe.docx",
                buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
        headers=_h("doc_o"),
    )
    assert up.status_code == 201, up.text
    doc = (await ac.get(f"/api/v1/documents/{up.json()['id']}", headers=_h("doc_o"))).json()
    assert doc["status"] == "ready"
    assert "Nani roasted jeera" in (doc["parsedText"] or "")
    assert not (doc["parsedText"] or "").startswith("PK")


@pytest.mark.asyncio
async def test_cross_family_conv_private_companion_and_chat_lang(client) -> None:
    ac, _ = client
    c1 = await _circle_with(ac, "f1_o", "f1_m", "f1_u")
    c2 = await _circle_with(ac, "f2_o")
    f1_conv = (await ac.post(f"/api/v1/circles/{c1}/conversations", json={"title": "F1 Chat"}, headers=_h("f1_o"))).json()

    # Cross-family sourceConversationId rejected in 3-Gen & Calls (A12); list_activities returns 200.
    tg_list = await ac.get(f"/api/v1/circles/{c2}/three-generations", headers=_h("f2_o"))
    assert tg_list.status_code == 200, tg_list.text
    assert tg_list.json() == []
    tg_bad = await ac.post(
        f"/api/v1/circles/{c2}/three-generations",
        json={"question": "Sunday ritual?", "category": "family_traditions", "sourceConversationId": f1_conv["id"]},
        headers=_h("f2_o"),
    )
    assert tg_bad.status_code in (400, 422)

    call_bad = await ac.post(
        "/api/v1/calls/rooms",
        json={"circleId": c2, "callType": "group", "conversationId": f1_conv["id"]},
        headers=_h("f2_o"),
    )
    assert call_bad.status_code in (400, 422)

    # Uninvited member blocked from private 1:1 call companion with 403 (C16 residual).
    priv_room = (
        await ac.post(
            "/api/v1/calls/rooms",
            json={"circleId": c1, "callType": "audio", "participantUserIds": ["f1_m"]},
            headers=_h("f1_o"),
        )
    ).json()
    comp = await ac.post(
        f"/api/v1/calls/rooms/{priv_room['id']}/companion",
        json={"phase": "before"},
        headers=_h("f1_u"),
    )
    assert comp.status_code == 403

    # Unknown chat language rejected (ASK-A6).
    bad_lang = await ac.post(
        "/api/v1/chat/sessions",
        json={"circleId": c1, "selectedLanguage": "xx-ZZ"},
        headers=_h("f1_o"),
    )
    assert bad_lang.status_code in (400, 422)

    # Conversation filter=voice/text and ?q= search across older messages (V8, V10).
    for i in range(3):
        await ac.post(f"/api/v1/conversations/{f1_conv['id']}/messages/text", json={"text": f"Old note {i} sarson ka saag" if i == 0 else f"Later msg {i}"}, headers=_h("f1_o"))
    voice_list = (await ac.get(f"/api/v1/circles/{c1}/conversations?filter=voice", headers=_h("f1_o"))).json()
    assert all(c["id"] != f1_conv["id"] for c in voice_list)
    search_list = (await ac.get(f"/api/v1/circles/{c1}/conversations?q=sarson", headers=_h("f1_o"))).json()
    assert any(c["id"] == f1_conv["id"] for c in search_list)


@pytest.mark.asyncio
async def test_before_pagination_sets_has_older_header(client) -> None:
    ac, _ = client
    cid = await _circle_with(ac, "pg_o")
    conv = (await ac.post(f"/api/v1/circles/{cid}/conversations", json={"title": "Long thread"}, headers=_h("pg_o"))).json()
    ids = []
    for i in range(8):
        r = (await ac.post(f"/api/v1/conversations/{conv['id']}/messages/text", json={"text": f"msg-{i}"}, headers=_h("pg_o"))).json()
        ids.append(r["id"])
    r_before = await ac.get(f"/api/v1/conversations/{conv['id']}/messages?before={ids[-1]}&limit=3", headers=_h("pg_o"))
    assert r_before.status_code == 200
    assert r_before.headers.get("X-Has-Older") == "true"


def test_sarvam_key_and_urls_strip_whitespace_and_quotes() -> None:
    from app.core.config import Settings

    s = Settings(
        sarvam_api_key=' "sk_dummy_value\n" ',
        sarvam_base_url=" https://api.sarvam.ai\n",
        sarvam_v2_base_url="https://api.sarvam.ai/v2 ",
    )
    assert s.sarvam_api_key == "sk_dummy_value"
    assert s.sarvam_base_url == "https://api.sarvam.ai"
    assert s.sarvam_v2_base_url == "https://api.sarvam.ai/v2"


@pytest.mark.asyncio
async def test_demo_login_allowlist_and_mocked_exchange(client, monkeypatch) -> None:
    import httpx
    from app.core.config import Settings, get_settings

    ac, app = client
    prev = app.dependency_overrides.get(get_settings)

    class _FakeResp:
        def __init__(self, status_code: int, payload: dict):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

    calls = []

    class _FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def post(self, url, headers=None, json=None):
            calls.append((url, json))
            if url.endswith("/admin/generate_link"):
                return _FakeResp(200, {"hashed_token": "tok_hash_123"})
            if url.endswith("/auth/v1/verify"):
                return _FakeResp(200, {"access_token": "jwt_abc", "refresh_token": "ref_xyz", "expires_in": 3600})
            return _FakeResp(404, {})

    monkeypatch.setattr(httpx, "AsyncClient", _FakeClient)

    def _override_settings(enabled: bool = True):
        return lambda: Settings(
            app_env="test",
            supabase_url="https://example.supabase.co",
            supabase_service_role_key="service-role-dummy",
            enable_demo_login=enabled,
            demo_login_emails="judge@baatloop.app,nani.demo@baatloop.app",
        )

    try:
        # 1. Non-demo emails must ALWAYS be rejected with 403.
        app.dependency_overrides[get_settings] = _override_settings(True)
        r_bad = await ac.post("/api/v1/auth/demo-login", json={"email": "real.user@example.com"})
        assert r_bad.status_code == 403
        assert len(calls) == 0

        # 2. Disabled flag must reject even allowlisted demo emails.
        app.dependency_overrides[get_settings] = _override_settings(False)
        r_off = await ac.post("/api/v1/auth/demo-login", json={"email": "judge@baatloop.app"})
        assert r_off.status_code == 403
        assert len(calls) == 0

        # 3. Allowlisted demo emails mint a real session via generate_link -> verify.
        app.dependency_overrides[get_settings] = _override_settings(True)
        for demo_email in ("judge@baatloop.app", "NANI.DEMO@BAATLOOP.APP"):
            r_ok = await ac.post("/api/v1/auth/demo-login", json={"email": demo_email})
            assert r_ok.status_code == 200
            body = r_ok.json()
            assert body["accessToken"] == "jwt_abc"
            assert body["refreshToken"] == "ref_xyz"
            assert body["expiresIn"] == 3600
            assert body["email"] == demo_email.lower()
        assert len(calls) == 4
    finally:
        if prev is not None:
            app.dependency_overrides[get_settings] = prev
        else:
            app.dependency_overrides.pop(get_settings, None)

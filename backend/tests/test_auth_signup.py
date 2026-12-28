from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.v1 import auth as auth_mod
from app.core.config import Settings, get_settings
from app.main import create_app


@pytest.fixture(autouse=True)
def _reset_hits():
    auth_mod._signup_hits.clear()
    yield
    auth_mod._signup_hits.clear()


def _fake_settings(srk: str = "service-role-test-key", url: str = "https://proj.supabase.co") -> Settings:
    return Settings(
        app_env="production",
        allow_dev_auth=False,
        database_url="sqlite+aiosqlite:///:memory:",
        supabase_url=url,
        supabase_service_role_key=srk,
    )


async def test_instant_signup_preconfirms_user():
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: _fake_settings()

    fake_resp = MagicMock(status_code=200)
    fake_resp.json.return_value = {"id": "user-123", "email": "new@example.com"}

    mock_post = AsyncMock(return_value=fake_resp)
    mock_client = AsyncMock()
    mock_client.__aenter__.return_value.post = mock_post

    with patch("app.api.v1.auth.httpx.AsyncClient", return_value=mock_client):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post("/api/v1/auth/signup", json={"email": "New@Example.com", "password": "password123"})

    assert resp.status_code == 201
    assert resp.json() == {"created": True, "email": "new@example.com"}
    call_kwargs = mock_post.call_args.kwargs
    assert mock_post.call_args.args[0] == "https://proj.supabase.co/auth/v1/admin/users"
    assert call_kwargs["json"] == {"email": "new@example.com", "password": "password123", "email_confirm": True}
    assert "app_metadata" not in call_kwargs["json"]


async def test_instant_signup_duplicate_returns_409():
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: _fake_settings()

    fake_resp = MagicMock(status_code=422)
    fake_resp.json.return_value = {"error_code": "email_exists", "msg": "A user with this email address has already been registered"}

    mock_post = AsyncMock(return_value=fake_resp)
    mock_client = AsyncMock()
    mock_client.__aenter__.return_value.post = mock_post

    with patch("app.api.v1.auth.httpx.AsyncClient", return_value=mock_client):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post("/api/v1/auth/signup", json={"email": "dup@example.com", "password": "password123"})

    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "email_exists"


async def test_instant_signup_missing_config_returns_503():
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: _fake_settings(srk="")

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post("/api/v1/auth/signup", json={"email": "a@example.com", "password": "password123"})

    assert resp.status_code == 503


async def test_instant_signup_short_password_and_rate_limit():
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: _fake_settings()

    fake_resp = MagicMock(status_code=201)
    mock_post = AsyncMock(return_value=fake_resp)
    mock_client = AsyncMock()
    mock_client.__aenter__.return_value.post = mock_post

    with patch("app.api.v1.auth.httpx.AsyncClient", return_value=mock_client):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            bad = await client.post("/api/v1/auth/signup", json={"email": "a@example.com", "password": "short"})
            assert bad.status_code == 422

            for i in range(10):
                r = await client.post(
                    "/api/v1/auth/signup",
                    headers={"x-forwarded-for": "203.0.113.5"},
                    json={"email": f"u{i}@example.com", "password": "password123"},
                )
                assert r.status_code == 201

            blocked = await client.post(
                "/api/v1/auth/signup",
                headers={"x-forwarded-for": "203.0.113.5"},
                json={"email": "u11@example.com", "password": "password123"},
            )
            assert blocked.status_code == 429

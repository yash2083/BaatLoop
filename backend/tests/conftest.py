import os
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.config import get_settings
from app.db.session import init_db, reset_engine
from app.main import create_app
from app.services.sarvam.client import reset_ai_rate_limits


@pytest.fixture
async def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test.db"
    storage_dir = tmp_path / "storage"
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("ALLOW_DEV_AUTH", "true")
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{db_file}")
    monkeypatch.setenv("STORAGE_BACKEND", "local")
    monkeypatch.setenv("LOCAL_STORAGE_DIR", str(storage_dir))
    monkeypatch.setenv("SARVAM_API_KEY", "")
    monkeypatch.setenv("ENABLE_PROVISIONED_MODELS", "false")
    monkeypatch.setenv("SIGNING_SECRET", "test-signing-secret")
    get_settings.cache_clear()
    reset_ai_rate_limits()
    await reset_engine()
    await init_db()

    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac, app

    await reset_engine()
    reset_ai_rate_limits()
    get_settings.cache_clear()
    os.environ.pop("DATABASE_URL", None)


def auth(user_id: str, email: str | None = None) -> dict[str, str]:
    mail = email or f"{user_id}@family.test"
    return {"Authorization": f"Bearer dev:{user_id}:{mail}"}

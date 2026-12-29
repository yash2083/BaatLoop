"""Regression tests for Batch 6: production docs hardening and timezone-aware quiet hours."""

from datetime import datetime, timezone

from app.core.config import get_settings
from app.main import create_app
from app.models.entities import UserSettings
from app.services.whatsapp.handler import _in_quiet_hours
from httpx import ASGITransport, AsyncClient


async def test_production_disables_openapi_docs(monkeypatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("ALLOW_DEV_AUTH", "false")
    monkeypatch.setenv("SIGNING_SECRET", "prod-test-secret-strong-enough-123456")
    get_settings.cache_clear()
    try:
        prod_app = create_app()
        async with AsyncClient(transport=ASGITransport(app=prod_app), base_url="http://test") as ac:
            assert (await ac.get("/docs")).status_code == 404
            assert (await ac.get("/redoc")).status_code == 404
            assert (await ac.get("/openapi.json")).status_code == 404
    finally:
        get_settings.cache_clear()


def test_quiet_hours_uses_local_timezone_not_utc() -> None:
    prefs = UserSettings(quiet_hours_enabled=True, quiet_from="22:00", quiet_to="07:00")
    # 17:30 UTC == 23:00 IST -> inside 22:00-07:00 quiet hours in Asia/Kolkata, NOT in UTC.
    utc_1730 = datetime(2026, 12, 29, 17, 30, tzinfo=timezone.utc)
    assert _in_quiet_hours(prefs, now=utc_1730, tz_name="Asia/Kolkata") is True
    assert _in_quiet_hours(prefs, now=utc_1730, tz_name="UTC") is False

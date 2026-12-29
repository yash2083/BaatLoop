import httpx
import pytest

from app.core.config import Settings
from app.core.errors import CreditExhaustedError, ProviderError
from app.services.sarvam.client import SarvamClient
from app.services.sarvam.embeddings import cosine_similarity
from app.services.sarvam.translation import select_translation_model
from tests.conftest import auth


def test_translation_router():
    s = Settings()
    assert select_translation_model("kn-IN", "en-IN", "natural", s) == ("sarvam-translate:v1", "formal")
    assert select_translation_model("kn-IN", "en-IN", "literal", s) == ("sarvam-translate:v1", "formal")
    assert select_translation_model("kn-IN", "en-IN", "codemix", s) == ("mayura:v1", "modern-colloquial")
    assert select_translation_model("as-IN", "en-IN", "codemix", s) == ("sarvam-translate:v1", "formal")


def test_cosine_similarity():
    assert round(cosine_similarity([1.0, 0.0], [1.0, 0.0]), 4) == 1.0
    assert round(cosine_similarity([1.0, 0.0], [0.0, 1.0]), 4) == 0.0


async def test_sarvam_client_never_retries_402():
    calls = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(402, json={"error": "insufficient_credits"})

    settings = Settings(sarvam_api_key="test-key", ai_job_max_retries=2)
    sc = SarvamClient(settings=settings, transport=httpx.MockTransport(handler))
    with pytest.raises(CreditExhaustedError):
        await sc.request_json("POST", "https://api.sarvam.ai/translate", json_body={})
    assert calls == 1


async def test_sarvam_client_retries_429():
    calls = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls < 2:
            return httpx.Response(429, json={"error": "rate_limit"})
        return httpx.Response(200, json={"ok": True})

    settings = Settings(sarvam_api_key="test-key", ai_job_max_retries=2)
    sc = SarvamClient(settings=settings, transport=httpx.MockTransport(handler))
    data, _ = await sc.request_json("POST", "https://api.sarvam.ai/translate", json_body={})
    assert data == {"ok": True}
    assert calls == 2


async def test_model_lab_access_and_provisioned_gating(client):
    ac, app = client
    from app.core.auth import AuthUser, get_current_user

    # Neither ordinary member nor ordinary circle owner can access Model Lab.
    circle_id = (await ac.post("/api/v1/circles", headers=auth("owner1"), json={"name": "Lab Circle"})).json()["id"]
    inv = (await ac.post(f"/api/v1/circles/{circle_id}/invites", headers=auth("owner1"))).json()["token"]
    await ac.post(f"/api/v1/invites/{inv}/accept", headers=auth("member1"))

    assert (await ac.get("/api/v1/dev/models", headers=auth("member1"))).status_code == 403
    assert (await ac.get("/api/v1/dev/models", headers=auth("owner1"))).status_code == 403

    # Genuine developer user can access Model Lab.
    app.dependency_overrides[get_current_user] = lambda: AuthUser(
        id="dev1", email="dev1@local.test", display_name="Dev", is_developer=True
    )
    models_res = await ac.get("/api/v1/dev/models", headers=auth("dev1"))
    assert models_res.status_code == 200
    by_id = {m["id"]: m for m in models_res.json()}
    assert by_id["sarvam-105b"]["access"] == "enabled"
    assert by_id["deepseekv4-pro"]["access"] == "not_enabled"
    assert by_id["kimi-k3.1-pro"]["access"] == "not_enabled"
    assert by_id["clef"]["type"] == "decision"
    assert by_id["embeddinggemma-2"]["type"] == "embedding"

    # Calling a provisioned model while disabled fails honestly.
    blocked = await ac.post(
        "/api/v1/dev/model-evaluations",
        headers=auth("dev1"),
        json={"modelId": "deepseekv4-pro", "testCaseId": "prompt-generation", "input": "Hi"},
    )
    assert blocked.status_code == 403

    # Usage endpoint works for developers.
    usage = await ac.get("/api/v1/dev/usage", headers=auth("dev1"))
    assert usage.status_code == 200
    assert "estimatedCreditsSpent" in usage.json()
    app.dependency_overrides.pop(get_current_user, None)

    # Incompatible model check directly on ChatModelProvider.
    from app.services.sarvam.chat import ChatModelProvider

    with pytest.raises(ProviderError):
        await ChatModelProvider(settings=Settings(sarvam_api_key="test")).generate(
            model_id="clef",
            messages=[{"role": "user", "content": "hi"}],
        )

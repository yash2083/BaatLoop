import asyncio
import time
from collections import defaultdict, deque
from contextvars import ContextVar
from typing import Any

import httpx
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.errors import AppError, CreditExhaustedError, ProviderError
from app.core.logging import logger
from app.db.base import utcnow
from app.models.entities import AiJobRun

_NON_RETRYABLE_STATUSES = {400, 401, 402, 403, 404, 422}
ai_actor_user_var: ContextVar[str | None] = ContextVar("ai_actor_user_id", default=None)
ai_actor_circle_var: ContextVar[str | None] = ContextVar("ai_actor_circle_id", default=None)
_RATE_WINDOW_SEC = 60.0
_user_ai_hits: dict[str, deque[float]] = defaultdict(deque)
_circle_ai_hits: dict[str, deque[float]] = defaultdict(deque)


def reset_ai_rate_limits() -> None:
    """Clear rolling AI rate-limit windows (used by automated tests)."""
    _user_ai_hits.clear()
    _circle_ai_hits.clear()


def _enforce_window(buckets: dict[str, deque[float]], key: str, max_hits: int, message: str) -> None:
    if max_hits <= 0:
        return
    now = time.monotonic()
    q = buckets[key]
    while q and (now - q[0]) > _RATE_WINDOW_SEC:
        q.popleft()
    if len(q) >= max_hits:
        raise AppError(429, "rate_limited", message)
    q.append(now)


def check_ai_rate_limit(
    settings: Settings,
    *,
    user_id: str | None = None,
    circle_id: str | None = None,
) -> None:
    eff_user = user_id or ai_actor_user_var.get()
    eff_circle = circle_id or ai_actor_circle_var.get()
    if eff_user:
        _enforce_window(
            _user_ai_hits,
            eff_user,
            settings.ai_rate_limit_per_user_per_minute,
            "Too many AI requests right now. Please wait a minute and try again.",
        )
    if eff_circle:
        _enforce_window(
            _circle_ai_hits,
            eff_circle,
            settings.ai_rate_limit_per_circle_per_minute,
            "Your family circle has reached its AI rate limit for this minute. Please wait briefly.",
        )


class SarvamClient:
    """HTTP wrapper for Sarvam APIs with bounded timeouts, retry policy, and redacted logging."""

    def __init__(self, settings: Settings | None = None, transport: httpx.AsyncBaseTransport | None = None):
        self.settings = settings or get_settings()
        self._transport = transport

    def require_configured(self) -> None:
        if not self.settings.sarvam_configured:
            raise ProviderError(
                message="SARVAM_API_KEY is not configured on the backend.",
                status_code=503,
                code="provider_unconfigured",
                retryable=False,
            )

    def _headers(self, extra: dict[str, str] | None = None) -> dict[str, str]:
        headers = {
            "api-subscription-key": self.settings.sarvam_api_key.strip().strip('"').strip("'").strip(),
            "Accept": "application/json",
        }
        if extra:
            headers.update(extra)
        return headers

    async def request_json(
        self,
        method: str,
        url: str,
        *,
        json_body: dict[str, Any] | None = None,
        files: dict[str, Any] | None = None,
        data: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
        action: str = "sarvam_call",
        model_id: str = "unknown",
    ) -> tuple[dict[str, Any], int]:
        self.require_configured()
        max_attempts = max(1, self.settings.ai_job_max_retries + 1)
        last_exc: Exception | None = None
        started = time.perf_counter()

        async with httpx.AsyncClient(
            timeout=self.settings.request_timeout_seconds,
            transport=self._transport,
        ) as client:
            for attempt in range(1, max_attempts + 1):
                try:
                    resp = await client.request(
                        method,
                        url,
                        json=json_body,
                        files=files,
                        data=data,
                        headers=self._headers(headers),
                    )
                except httpx.TimeoutException as exc:
                    last_exc = exc
                    logger.warning(
                        f"Sarvam timeout ({type(exc).__name__})",
                        extra={"action": action, "provider": "sarvam", "model_id": model_id, "error_type": type(exc).__name__},
                    )
                    if attempt == max_attempts:
                        raise ProviderError(
                            message="Language provider timed out.",
                            status_code=504,
                            code="provider_timeout",
                            retryable=True,
                        ) from exc
                    await asyncio.sleep(0.25 * (2 ** (attempt - 1)))
                    continue
                except httpx.HTTPError as exc:
                    last_exc = exc
                    logger.warning(
                        f"Sarvam network/protocol error ({type(exc).__name__})",
                        extra={"action": action, "provider": "sarvam", "model_id": model_id, "error_type": type(exc).__name__},
                    )
                    if attempt == max_attempts:
                        raise ProviderError(
                            message="Could not reach the language provider.",
                            status_code=502,
                            code="provider_network",
                            retryable=True,
                        ) from exc
                    await asyncio.sleep(0.25 * (2 ** (attempt - 1)))
                    continue

                elapsed_ms = int((time.perf_counter() - started) * 1000)
                if resp.status_code == 402:
                    logger.warning(
                        "Sarvam insufficient credits",
                        extra={"action": action, "provider": "sarvam", "model_id": model_id, "status": 402, "duration_ms": elapsed_ms},
                    )
                    raise CreditExhaustedError("Provider reported insufficient credits (HTTP 402).")

                if resp.status_code in _NON_RETRYABLE_STATUSES:
                    logger.warning(
                        f"Sarvam non-retryable error ({resp.status_code})",
                        extra={"action": action, "provider": "sarvam", "model_id": model_id, "status": resp.status_code, "duration_ms": elapsed_ms},
                    )
                    raise ProviderError(
                        message=f"Language provider rejected the request (HTTP {resp.status_code}).",
                        status_code=502 if resp.status_code in (401, 403) else resp.status_code,
                        code=f"provider_http_{resp.status_code}",
                        retryable=False,
                    )

                if resp.status_code == 429 or resp.status_code >= 500:
                    if attempt == max_attempts:
                        raise ProviderError(
                            message=f"Language provider temporarily unavailable (HTTP {resp.status_code}).",
                            status_code=503 if resp.status_code == 429 else 502,
                            code=f"provider_http_{resp.status_code}",
                            retryable=True,
                        )
                    await asyncio.sleep(0.25 * (2 ** (attempt - 1)))
                    continue

                logger.info(
                    "Sarvam call succeeded",
                    extra={"action": action, "provider": "sarvam", "model_id": model_id, "status": resp.status_code, "duration_ms": elapsed_ms},
                )
                return resp.json(), elapsed_ms

        raise ProviderError(f"Language provider request failed: {last_exc}")


async def check_credit_reserve(
    db: AsyncSession,
    settings: Settings | None = None,
    *,
    user_id: str | None = None,
    circle_id: str | None = None,
) -> None:
    cfg = settings or get_settings()
    check_ai_rate_limit(cfg, user_id=user_id, circle_id=circle_id)
    result = await db.execute(select(func.coalesce(func.sum(AiJobRun.estimated_credits), 0.0)))
    spent = float(result.scalar_one() or 0.0)
    remaining = cfg.credit_budget - spent
    if remaining <= cfg.credit_reserve_threshold:
        raise CreditExhaustedError(
            f"Credit reserve threshold reached ({remaining:.2f} remaining <= {cfg.credit_reserve_threshold:.2f})."
        )
    if spent >= cfg.credit_warning_threshold:
        logger.warning(
            "Credit warning threshold reached",
            extra={"action": "credit_warning", "provider": "sarvam", "status": "warning"},
        )


async def record_job_run(
    db: AsyncSession,
    *,
    job_type: str,
    model_id: str,
    status: str,
    user_id: str | None = None,
    circle_id: str | None = None,
    input_tokens: int | None = None,
    output_tokens: int | None = None,
    latency_ms: int | None = None,
    estimated_credits: float = 0.0,
    error_code: str | None = None,
    idempotency_key: str | None = None,
) -> AiJobRun:
    run = AiJobRun(
        user_id=user_id,
        circle_id=circle_id,
        job_type=job_type,
        provider="sarvam",
        model_id=model_id,
        status=status,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        latency_ms=latency_ms,
        estimated_credits=estimated_credits,
        error_code=error_code,
        idempotency_key=idempotency_key,
        completed_at=utcnow(),
    )
    db.add(run)
    await db.flush()
    return run

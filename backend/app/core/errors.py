from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.core.logging import logger, request_id_var


class AppError(Exception):
    def __init__(self, status_code: int, code: str, message: str):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


class UnauthorizedError(AppError):
    def __init__(self, message: str = "Authentication required."):
        super().__init__(401, "unauthorized", message)


class ForbiddenError(AppError):
    def __init__(self, message: str = "You do not have access to this resource."):
        super().__init__(403, "forbidden", message)


class NotFoundError(AppError):
    def __init__(self, message: str = "Resource not found."):
        super().__init__(404, "not_found", message)


class ValidationAppError(AppError):
    def __init__(self, message: str):
        super().__init__(400, "validation_error", message)


class ProviderError(AppError):
    def __init__(
        self,
        message: str = "Language provider is temporarily unavailable.",
        status_code: int = 502,
        code: str = "provider_error",
        retryable: bool = True,
    ):
        super().__init__(status_code, code, message)
        self.retryable = retryable


class CreditExhaustedError(ProviderError):
    def __init__(self, message: str = "Credit reserve reached; optional AI job skipped."):
        super().__init__(message=message, status_code=402, code="insufficient_credits", retryable=False)


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(_request: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": {
                    "code": exc.code,
                    "message": exc.message,
                    "requestId": request_id_var.get(),
                }
            },
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(_request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error", extra={"action": "unhandled_exception"})
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "internal_error",
                    "message": "Something went wrong. Please try again.",
                    "requestId": request_id_var.get(),
                }
            },
        )

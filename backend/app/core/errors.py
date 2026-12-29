from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DBAPIError, DataError, IntegrityError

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


def _is_invalid_id_error(exc: DBAPIError) -> bool:
    orig = getattr(exc, "orig", None)
    sqlstate = getattr(orig, "sqlstate", None) or getattr(orig, "pgcode", None)
    if sqlstate == "22P02":
        return True
    msg = str(orig or exc).lower()
    return "invalid input syntax for type uuid" in msg or "invalid uuid" in msg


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

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
        first = exc.errors()[0] if exc.errors() else None
        msg = "Please check the information you entered and try again."
        if first and isinstance(first.get("msg"), str):
            loc = ".".join(str(p) for p in first.get("loc", []) if p != "body")
            detail = first["msg"].replace("Value error, ", "")
            msg = f"{loc}: {detail}" if loc else detail
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "validation_error",
                    "message": msg[:240],
                    "requestId": request_id_var.get(),
                }
            },
        )

    @app.exception_handler(DataError)
    async def handle_data_error(_request: Request, exc: DataError) -> JSONResponse:
        if _is_invalid_id_error(exc):
            return JSONResponse(
                status_code=404,
                content={
                    "error": {
                        "code": "not_found",
                        "message": "Resource not found.",
                        "requestId": request_id_var.get(),
                    }
                },
            )
        return JSONResponse(
            status_code=400,
            content={
                "error": {
                    "code": "validation_error",
                    "message": "Invalid input value.",
                    "requestId": request_id_var.get(),
                }
            },
        )

    @app.exception_handler(IntegrityError)
    async def handle_integrity_error(_request: Request, _exc: IntegrityError) -> JSONResponse:
        logger.warning("Database integrity conflict", extra={"action": "integrity_error"})
        return JSONResponse(
            status_code=409,
            content={
                "error": {
                    "code": "conflict",
                    "message": "This change conflicted with an existing record. Please refresh and try again.",
                    "requestId": request_id_var.get(),
                }
            },
        )

    @app.exception_handler(DBAPIError)
    async def handle_dbapi_error(_request: Request, exc: DBAPIError) -> JSONResponse:
        if _is_invalid_id_error(exc):
            return JSONResponse(
                status_code=404,
                content={
                    "error": {
                        "code": "not_found",
                        "message": "Resource not found.",
                        "requestId": request_id_var.get(),
                    }
                },
            )
        logger.exception("Database error", extra={"action": "dbapi_error"})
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

    @app.exception_handler(Exception)
    async def handle_unexpected_error(_request: Request, _exc: Exception) -> JSONResponse:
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

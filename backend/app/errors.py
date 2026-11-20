"""API errors carry a stable machine-readable `code` (plus optional `params`) next to the English `detail`.
The frontend translates by code and falls back to `detail`."""
from __future__ import annotations

from fastapi import HTTPException

_DEFAULT_CODES = {400: "bad_request", 401: "not_authenticated", 403: "forbidden", 404: "not_found", 405: "method_not_allowed",
                  409: "conflict", 422: "validation_error", 429: "rate_limited", 500: "server_error", 503: "unavailable"}


class ApiError(HTTPException):
    def __init__(self, status_code: int, code: str, detail: str, **params):
        super().__init__(status_code, detail)
        self.code = code
        self.params = params


def default_code(status_code: int) -> str:
    return _DEFAULT_CODES.get(status_code, "error")

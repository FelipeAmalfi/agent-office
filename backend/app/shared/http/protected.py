"""Shared protected read HTTP boundary helpers; no resource/application imports."""

import re
from typing import Any

import anyio
from fastapi import Request
from starlette.requests import ClientDisconnect
from starlette.responses import JSONResponse

UUID4_PATTERN = r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"
_BEARER = re.compile(rb"(?i:Bearer) ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)")
_MAX_HEADER = 8199  # verifier accepts up to 8192 token characters
NO_STORE_HEADERS = {"Cache-Control": "no-store"}
_NO_STORE_SCHEMA = {"required": True, "schema": {"type": "string", "const": "no-store"}}
_CHALLENGE_SCHEMA = {"required": True, "schema": {"type": "string", "const": "Bearer"}}
_PROBLEMS = {
    400: ("Invalid request", "INVALID_REQUEST"),
    401: ("Authentication required", "AUTHENTICATION_REQUIRED"),
    404: ("Space unavailable", "SPACE_NOT_FOUND"),
    503: ("Service unavailable", "SERVICE_UNAVAILABLE"),
}
PROBLEM_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["type", "title", "status", "code"],
    "properties": {
        "type": {"type": "string", "const": "about:blank"},
        "title": {"type": "string"},
        "status": {"type": "integer", "enum": [400, 401, 404, 503]},
        "code": {"type": "string"},
    },
}


def problem(status: int) -> JSONResponse:
    title, code = _PROBLEMS[status]
    headers = dict(NO_STORE_HEADERS)
    if status == 401:
        headers["WWW-Authenticate"] = "Bearer"
    return JSONResponse(
        {"type": "about:blank", "title": title, "status": status, "code": code},
        status_code=status,
        headers=headers,
        media_type="application/problem+json",
    )


def bearer_token(request: Request) -> str | None:
    values = [value for key, value in request.scope["headers"] if key.lower() == b"authorization"]
    if len(values) != 1 or len(values[0]) > _MAX_HEADER:
        return None
    match = _BEARER.fullmatch(values[0])
    return match.group(1).decode("ascii") if match is not None else None


async def unexpected_input(request: Request) -> bool:
    if request.scope.get("query_string"):
        return True
    # Read no more than the first nonempty chunk, never accumulate payload.
    try:
        with anyio.fail_after(1):
            async for chunk in request.stream():
                if chunk:
                    return True
    except (TimeoutError, ClientDisconnect):
        return True
    return False


def responses() -> dict[int | str, dict[str, Any]]:
    response: dict[int | str, dict[str, Any]] = {
        200: {"headers": {"Cache-Control": _NO_STORE_SCHEMA}}
    }
    for status, (title, _) in _PROBLEMS.items():
        headers = {"Cache-Control": _NO_STORE_SCHEMA}
        if status == 401:
            headers["WWW-Authenticate"] = _CHALLENGE_SCHEMA
        response[status] = {
            "description": title,
            "headers": headers,
            "content": {"application/problem+json": {"schema": PROBLEM_SCHEMA}},
        }
    return response

"""Strict HTTP transport for the authenticated, read-only Space slice."""

import logging
import re
from typing import Annotated, Any, Literal

import anyio
from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import MutableHeaders
from starlette.requests import ClientDisconnect
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.application.authenticate import AuthenticationDenied, AuthenticationUnavailable
from app.application.get_space import SpaceLookupFailed, SpaceUnavailable
from app.domain.identifiers import SpaceId

UUID4_PATTERN = r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"
_BEARER = re.compile(rb"(?i:Bearer) ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)")
_MAX_HEADER = 8199  # verifier accepts up to 8192 token characters
_HEADERS = {"Cache-Control": "no-store"}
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
router = APIRouter(tags=["spaces"])
_LOG = logging.getLogger(__name__)


class NoSpaceCache:
    """Also prohibit caching preflight and unmatched methods on this route prefix."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not scope["path"].startswith("/api/v1/spaces/"):
            await self.app(scope, receive, send)
            return

        started = False

        async def no_store(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)["Cache-Control"] = "no-store"
                started = True
            await send(message)

        try:
            await self.app(scope, receive, no_store)
            return
        except Exception:
            # Record only a fixed category, never exception/trace/request values.
            _LOG.error("Unexpected protected Space failure")
        # Outside exception handling: no raw cause/context reaches the server.
        if started:
            # The no-store header was already sent. Do not attempt a second response.
            raise RuntimeError("Protected response interrupted") from None
        await _problem(503)(scope, receive, no_store)


class BudgetView(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    currency: Literal["BRL", "USD"]
    limitMinor: Annotated[int, Field(ge=0, le=2147483647)]


class SpaceView(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    id: Annotated[str, Field(pattern=UUID4_PATTERN)]
    displayName: Annotated[str, Field(min_length=1, max_length=120)]
    budget: BudgetView


def _problem(status: int) -> JSONResponse:
    title, code = _PROBLEMS[status]
    headers = dict(_HEADERS)
    if status == 401:
        headers["WWW-Authenticate"] = "Bearer"
    return JSONResponse(
        {"type": "about:blank", "title": title, "status": status, "code": code},
        status_code=status,
        headers=headers,
        media_type="application/problem+json",
    )


def _token(request: Request) -> str | None:
    values = [value for key, value in request.scope["headers"] if key.lower() == b"authorization"]
    if len(values) != 1 or len(values[0]) > _MAX_HEADER:
        return None
    match = _BEARER.fullmatch(values[0])
    return match.group(1).decode("ascii") if match is not None else None


async def _unexpected_input(request: Request) -> bool:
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


def _responses() -> dict[int | str, dict[str, Any]]:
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


@router.get(
    "/api/v1/spaces/{spaceId}",
    response_model=SpaceView,
    operation_id="getSpace",
    responses=_responses(),
    openapi_extra={
        "security": [{"bearerAuth": []}],
        "parameters": [
            {
                "name": "spaceId",
                "in": "path",
                "required": True,
                "schema": {"type": "string", "pattern": UUID4_PATTERN},
            }
        ],
    },
)
async def get_space(request: Request) -> JSONResponse:
    token = _token(request)
    if token is None:
        return _problem(401)
    services = request.app.state.space_services
    if services is None:
        return _problem(503)
    try:
        principal = await run_in_threadpool(services.authenticate.execute, token)
    except AuthenticationDenied:
        return _problem(401)
    except AuthenticationUnavailable:
        return _problem(503)
    try:
        space_id = SpaceId.parse(request.path_params["spaceId"])
    except (TypeError, ValueError):
        return _problem(404)
    if await _unexpected_input(request):
        return _problem(400)
    try:
        space = await run_in_threadpool(services.get_space.execute, principal, space_id)
    except SpaceUnavailable:
        return _problem(404)
    except SpaceLookupFailed:
        return _problem(503)
    view = SpaceView(
        id=space.id.as_text(),
        displayName=space.display_name,
        budget=BudgetView(
            currency=space.budget.currency.value, limitMinor=space.budget.limit_minor
        ),
    )
    return JSONResponse(view.model_dump(), headers=_HEADERS)

"""Strict HTTP transport for the authenticated, read-only Space slice."""

import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import MutableHeaders
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.application.get_space import SpaceLookupFailed, SpaceUnavailable
from app.contexts.identity.application.authenticate import (
    AuthenticationDenied,
    AuthenticationUnavailable,
)
from app.shared.http.protected import NO_STORE_HEADERS as _HEADERS
from app.shared.http.protected import UUID4_PATTERN
from app.shared.http.protected import bearer_token as _token
from app.shared.http.protected import problem as _problem
from app.shared.http.protected import responses as _responses
from app.shared.http.protected import unexpected_input as _unexpected_input
from app.shared.kernel.identifiers import SpaceId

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

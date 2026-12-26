"""Shared transport protection for the Space and nested Run HTTP prefix."""

import logging

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.shared.http.protected import problem as _problem

# Preserve the historical logger name for existing log filters and diagnostics.
_LOG = logging.getLogger("app.api.spaces")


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

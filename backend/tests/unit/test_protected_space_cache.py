"""AO023 actual middleware characterization before moving shared transport."""

import json
import logging

import pytest
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.shared.http.protected_space_cache import NoSpaceCache

LOGGER = "app.api.spaces"
CATEGORY = "Unexpected protected Space failure"
SPACE = "/api/v1/spaces/11111111-1111-4111-8111-111111111111"
RUN = SPACE + "/runs/22222222-2222-4222-8222-222222222222"


async def receive() -> Message:
    return {"type": "http.request", "body": b"", "more_body": False}


def scope(path: str) -> Scope:
    return {"type": "http", "path": path, "method": "GET"}


async def response_start(send: Send, *, status: int = 200) -> None:
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [(b"cache-control", b"public")],
        }
    )


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("path", "protected"),
    [
        (SPACE, True),
        (RUN, True),
        ("/api/v1/spaces/", True),
        ("/health", False),
        ("/api/v1/spaces", False),
        ("/api/v1/spaces-other/a", False),
    ],
)
async def test_prefix_exact_and_response_headers(path: str, protected: bool) -> None:
    sent: list[Message] = []

    async def send(message: Message) -> None:
        sent.append(message)

    async def downstream(_: Scope, __: Receive, output: Send) -> None:
        await response_start(output)
        await output({"type": "http.response.body", "body": b"synthetic"})

    await NoSpaceCache(downstream)(scope(path), receive, send)
    assert len(sent) == 2
    assert dict(sent[0]["headers"])[b"cache-control"] == (b"no-store" if protected else b"public")


@pytest.mark.anyio
@pytest.mark.parametrize("path", [SPACE, RUN])
async def test_unexpected_pre_start_failure_is_sanitized(
    path: str,
    caplog: pytest.LogCaptureFixture,
) -> None:
    sent: list[Message] = []

    async def send(message: Message) -> None:
        sent.append(message)

    async def downstream(_: Scope, __: Receive, ___: Send) -> None:
        raise RuntimeError("synthetic protected detail")

    with caplog.at_level(logging.ERROR, logger=LOGGER):
        await NoSpaceCache(downstream)(scope(path), receive, send)
    assert len(sent) == 2 and sent[0]["status"] == 503
    headers = dict(sent[0]["headers"])
    assert headers[b"cache-control"] == b"no-store"
    assert headers[b"content-type"] == b"application/problem+json"
    assert json.loads(sent[1]["body"]) == {
        "type": "about:blank",
        "title": "Service unavailable",
        "status": 503,
        "code": "SERVICE_UNAVAILABLE",
    }
    assert [(record.name, record.getMessage()) for record in caplog.records] == [(LOGGER, CATEGORY)]
    assert "synthetic protected detail" not in caplog.text and path not in caplog.text


@pytest.mark.anyio
@pytest.mark.parametrize("path", [SPACE, RUN])
async def test_post_start_failure_does_not_send_second_response(
    path: str,
    caplog: pytest.LogCaptureFixture,
) -> None:
    sent: list[Message] = []

    async def send(message: Message) -> None:
        sent.append(message)

    async def downstream(_: Scope, __: Receive, output: Send) -> None:
        await response_start(output)
        raise RuntimeError("synthetic protected detail")

    with (
        caplog.at_level(logging.ERROR, logger=LOGGER),
        pytest.raises(
            RuntimeError,
            match="^Protected response interrupted$",
        ) as caught,
    ):
        await NoSpaceCache(downstream)(scope(path), receive, send)
    assert len(sent) == 1 and sent[0]["type"] == "http.response.start"
    assert dict(sent[0]["headers"])[b"cache-control"] == b"no-store"
    assert caught.value.__cause__ is None and caught.value.__context__ is None
    assert [(record.name, record.getMessage()) for record in caplog.records] == [(LOGGER, CATEGORY)]
    assert "synthetic protected detail" not in caplog.text


@pytest.mark.anyio
async def test_nonprotected_failure_is_not_swallowed(caplog: pytest.LogCaptureFixture) -> None:
    sent: list[Message] = []

    async def send(message: Message) -> None:
        sent.append(message)

    async def downstream(_: Scope, __: Receive, ___: Send) -> None:
        raise RuntimeError("synthetic health error")

    app: ASGIApp = NoSpaceCache(downstream)
    with pytest.raises(RuntimeError, match="^synthetic health error$"):
        await app(scope("/health"), receive, send)
    assert not sent
    assert not caplog.records

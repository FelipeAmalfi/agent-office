"""HTTP boundary checks without a database or an authentication bypass."""

import logging

import httpx
import pytest

from app.config import Settings
from app.contexts.spaces.api import spaces
from app.main import create_app

SPACE = "/api/v1/spaces/11111111-1111-4111-8111-111111111111"


@pytest.mark.anyio
@pytest.mark.parametrize(
    "headers",
    [
        [],
        [("Authorization", "Basic abc")],
        [("Authorization", "Bearer abc")],
        [("Authorization", "Bearer  a.b.c")],
        [("Authorization", "Bearer\ta.b.c")],
        [("Authorization", "Bearer a.b.c, Bearer a.b.c")],
        [("Authorization", "Bearer a.b.c"), ("Authorization", "Bearer a.b.c")],
        [("Authorization", "Bearer a.b.c ")],
        [("Authorization", "Bearer " + "a" * 8193 + ".b.c")],
        [("Cookie", "access=a.b.c")],
        [("X-Actor-Id", "synthetic")],
    ],
)
async def test_malformed_authorization_denied_before_unavailable_config(
    headers: list[tuple[str, str]],
) -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app(Settings(), source={})),
        base_url="http://testserver",
    ) as client:
        response = await client.get(SPACE, headers=headers)
    assert response.status_code == 401
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["www-authenticate"] == "Bearer"
    assert response.headers["content-type"] == "application/problem+json"
    assert response.json() == {
        "type": "about:blank",
        "title": "Authentication required",
        "status": 401,
        "code": "AUTHENTICATION_REQUIRED",
    }


@pytest.mark.anyio
async def test_invalid_partial_config_is_fail_closed_and_health_independent() -> None:
    source = {"AGENT_OFFICE_AUTH_ISSUER": "https://example.test"}
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app(Settings(), source=source)),
        base_url="http://testserver",
    ) as client:
        response = await client.get(SPACE, headers={"Authorization": "bEaReR a.b.c"})
        assert response.status_code == 503
        assert response.headers["cache-control"] == "no-store"
        assert response.json() == {
            "type": "about:blank",
            "title": "Service unavailable",
            "status": 503,
            "code": "SERVICE_UNAVAILABLE",
        }
        assert (await client.get("/health")).json() == {"status": "ok"}


@pytest.mark.anyio
async def test_explicit_cors_preflight_without_auth_or_db() -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(
            app=create_app(Settings(allowed_origins=("https://allowed.example.test",)), source={})
        ),
        base_url="http://testserver",
    ) as client:
        headers = {
            "Origin": "https://allowed.example.test",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        }
        response = await client.options(SPACE, headers=headers)
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["access-control-allow-origin"] == headers["Origin"]
        assert "access-control-allow-credentials" not in response.headers
        headers["Origin"] = "https://denied.example.test"
        denied = await client.options(SPACE, headers=headers)
        assert denied.status_code == 400
        assert "access-control-allow-origin" not in denied.headers


@pytest.mark.anyio
async def test_unexpected_fault_is_sanitized_and_no_store(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    def corrupt(_: spaces.Request) -> str:
        raise RuntimeError("synthetic-internal-detail-must-not-escape")

    monkeypatch.setattr(spaces, "_token", corrupt)
    with caplog.at_level(logging.ERROR, logger="app.api.spaces"):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=create_app(Settings(), source={})),
            base_url="http://testserver",
        ) as client:
            response = await client.get(SPACE)
            assert response.status_code == 503
            assert response.headers["cache-control"] == "no-store"
            assert response.headers["content-type"] == "application/problem+json"
            assert response.json() == {
                "type": "about:blank",
                "title": "Service unavailable",
                "status": 503,
                "code": "SERVICE_UNAVAILABLE",
            }
            assert (await client.get("/health")).json() == {"status": "ok"}
    assert "Unexpected protected Space failure" in caplog.text
    assert "synthetic-internal-detail-must-not-escape" not in caplog.text
    assert SPACE not in caplog.text

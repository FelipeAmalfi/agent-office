import httpx
import pytest

from app.config import Settings
from app.main import create_app


@pytest.mark.anyio
async def test_health_is_public_and_returns_no_details() -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app(Settings())), base_url="http://testserver"
    ) as client:
        response = await client.get("/health")
        assert response.status_code == 200
        assert response.json() == {"status": "ok"}
        assert response.headers["cache-control"] == "no-store"


@pytest.mark.anyio
@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer invalid"}])
async def test_health_stays_public_when_services_are_disabled(
    headers: dict[str, str],
) -> None:
    app = create_app(Settings(), source={})
    assert app.state.space_services is None
    assert app.state.run_snapshot_service is None
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        response = await client.get("/health", headers=headers)
        assert response.status_code == 200
        assert response.json() == {"status": "ok"}
        assert response.headers["cache-control"] == "no-store"


@pytest.mark.anyio
async def test_no_unimplemented_contract_operations_or_docs_by_default() -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app(Settings())), base_url="http://testserver"
    ) as client:
        assert (await client.get("/docs")).status_code == 404
        assert (await client.get("/openapi.json")).status_code == 404
        assert (await client.post("/api/v1/runs", json={})).status_code == 404


@pytest.mark.anyio
async def test_explicit_documentation() -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app(Settings(expose_docs=True))),
        base_url="http://testserver",
    ) as client:
        response = await client.get("/openapi.json")
        assert response.status_code == 200
        assert set(response.json()["paths"]) == {
            "/health",
            "/api/v1/spaces/{spaceId}",
            "/api/v1/spaces/{spaceId}/runs/{runId}",
        }


@pytest.mark.anyio
async def test_cors_disabled_by_default() -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app(Settings())), base_url="http://testserver"
    ) as client:
        response = await client.get("/health", headers={"Origin": "http://localhost:5173"})
        assert "access-control-allow-origin" not in response.headers


@pytest.mark.anyio
async def test_cors_is_an_explicit_allowlist_without_credentials() -> None:
    settings = Settings(allowed_origins=("http://localhost:5173",))
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app(settings)), base_url="http://testserver"
    ) as client:
        allowed = await client.get("/health", headers={"Origin": "http://localhost:5173"})
        denied = await client.get("/health", headers={"Origin": "https://untrusted.example"})
        assert allowed.headers["access-control-allow-origin"] == "http://localhost:5173"
        assert "access-control-allow-credentials" not in allowed.headers
        assert "access-control-allow-origin" not in denied.headers
        preflight = await client.options(
            "/health",
            headers={
                "Origin": "https://untrusted.example",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert preflight.status_code == 400
        assert "access-control-allow-origin" not in preflight.headers

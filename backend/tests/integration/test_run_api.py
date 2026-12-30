"""BDD S1/S3/S7: authenticated scoped snapshot HTTP contract, no database fake claims."""

from types import SimpleNamespace
from unittest.mock import Mock

import httpx
import pytest

from app.config import Settings
from app.contexts.identity.application.authenticate import (
    AuthenticationDenied,
    AuthenticationUnavailable,
)
from app.contexts.identity.domain.principal import Principal
from app.main import create_app
from app.shared.kernel.identifiers import PrincipalId

SPACE = "11111111-1111-4111-8111-111111111111"
RUN = "22222222-2222-4222-8222-222222222222"
PATH = f"/api/v1/spaces/{SPACE}/runs/{RUN}"
HEADERS = {"Authorization": "Bearer a.b.c"}
PRINCIPAL = Principal(PrincipalId.parse("33333333-3333-4333-8333-333333333333"))


@pytest.mark.anyio
@pytest.mark.parametrize(
    "headers",
    [
        [],
        [("Authorization", "Basic x")],
        [("Authorization", "Bearer a.b.c"), ("Authorization", "Bearer a.b.c")],
    ],
)
async def test_run_auth_before_path_input_without_config(headers: list[tuple[str, str]]) -> None:
    # Given unavailable config and malformed scope/body, when no valid bearer, then 401 first.
    app = create_app(Settings(), source={})
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        response = await client.request(
            "GET", "/api/v1/spaces/bad/runs/no?x=1", headers=headers, content=b"synthetic"
        )
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["code"] == "AUTHENTICATION_REQUIRED"


@pytest.mark.anyio
async def test_run_auth_service_and_reader_are_independently_unavailable() -> None:
    app = create_app(Settings(), source={})
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        assert (await client.get(PATH, headers=HEADERS)).status_code == 503
        auth = Mock(return_value=PRINCIPAL)
        app.state.space_services = SimpleNamespace(authenticate=SimpleNamespace(execute=auth))
        response = await client.get(PATH, headers=HEADERS)
        assert response.status_code == 503
        auth.assert_called_once_with("a.b.c")
        assert response.json()["code"] == "SERVICE_UNAVAILABLE"
        assert response.headers["cache-control"] == "no-store"
        assert (await client.get("/health")).json() == {"status": "ok"}


@pytest.mark.anyio
@pytest.mark.parametrize(
    "fault,status", [(AuthenticationDenied(), 401), (AuthenticationUnavailable(), 503)]
)
async def test_run_auth_failure_precedes_scope_and_input(fault: Exception, status: int) -> None:
    app = create_app(Settings(), source={})
    auth = Mock(side_effect=fault)
    reader = Mock()
    app.state.space_services = SimpleNamespace(authenticate=SimpleNamespace(execute=auth))
    app.state.run_snapshot_service = reader
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        response = await client.request(
            "GET", "/api/v1/spaces/bad/runs/no?x=1", headers=HEADERS, content=b"synthetic"
        )
    assert response.status_code == status
    assert response.headers["cache-control"] == "no-store"
    reader.execute.assert_not_called()
    auth.assert_called_once_with("a.b.c")


@pytest.mark.anyio
async def test_run_scope_and_input_validation_before_reader() -> None:
    app = create_app(Settings(), source={})
    app.state.space_services = SimpleNamespace(
        authenticate=SimpleNamespace(execute=Mock(return_value=PRINCIPAL))
    )
    reader = Mock()
    app.state.run_snapshot_service = reader
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        bad = await client.get(f"/api/v1/spaces/{SPACE}/runs/not-a-run", headers=HEADERS)
        assert bad.status_code == 404
        assert bad.json()["code"] == "RUN_NOT_FOUND"
        assert (await client.get(PATH + "?actor=synthetic", headers=HEADERS)).status_code == 400
        assert (
            await client.request("GET", PATH, headers=HEADERS, content=b"synthetic")
        ).status_code == 400
    reader.execute.assert_not_called()


@pytest.mark.anyio
async def test_run_preflight_no_store_and_old_global_route_absent() -> None:
    origin = "https://allowed.example.test"
    app = create_app(Settings(allowed_origins=(origin,)), source={})
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        for site, status in ((origin, 200), ("https://denied.example.test", 400)):
            response = await client.options(
                PATH,
                headers={
                    "Origin": site,
                    "Access-Control-Request-Method": "GET",
                    "Access-Control-Request-Headers": "Authorization",
                },
            )
            assert response.status_code == status
            assert response.headers["cache-control"] == "no-store"
            assert ("access-control-allow-origin" in response.headers) == (status == 200)
        assert (await client.get("/api/v1/runs/" + RUN, headers=HEADERS)).status_code == 404
        assert (await client.post(PATH, headers=HEADERS)).headers["cache-control"] == "no-store"


@pytest.mark.anyio
async def test_run_response_is_closed_and_error_distinctions_generic() -> None:
    from app.contexts.runs.application.get_run_snapshot import (
        RunSnapshotFailed,
        RunSnapshotUnavailable,
    )
    from app.contexts.runs.application.ports.run_snapshots import RunReadSnapshot
    from app.contexts.runs.domain.run import RunId, RunScope, RunStatus, Workflow
    from app.shared.kernel.identifiers import SpaceId

    scope = RunScope(PRINCIPAL.id, SpaceId.parse(SPACE), RunId.parse(RUN))
    app = create_app(Settings(allowed_origins=("https://allowed.example.test",)), source={})
    app.state.space_services = SimpleNamespace(
        authenticate=SimpleNamespace(execute=Mock(return_value=PRINCIPAL))
    )
    reader = Mock()
    reader.execute.return_value = RunReadSnapshot(
        scope, RunStatus.COMPLETED, Workflow.TWO_SPECIALISTS, 3
    )
    app.state.run_snapshot_service = reader
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        response = await client.get(PATH, headers=HEADERS)
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"
        assert response.json() == {
            "id": RUN,
            "spaceId": SPACE,
            "status": "completed",
            "workflowVersion": "synthetic-two-specialists@1",
            "revision": 3,
        }
        reader.execute.assert_called_once_with(PRINCIPAL, scope.space, scope.run)
        reader.execute.side_effect = RunSnapshotUnavailable()
        denied = await client.get(PATH, headers=HEADERS)
        malformed = await client.get(f"/api/v1/spaces/{SPACE}/runs/bad", headers=HEADERS)
        assert denied.status_code == malformed.status_code == 404
        assert (
            denied.json()
            == malformed.json()
            == {
                "type": "about:blank",
                "title": "Run unavailable",
                "status": 404,
                "code": "RUN_NOT_FOUND",
            }
        )
        reader.execute.side_effect = RunSnapshotFailed()
        unavailable = await client.get(PATH, headers=HEADERS)
        assert unavailable.status_code == 503
        assert unavailable.json()["code"] == "SERVICE_UNAVAILABLE"
        for item in (denied, malformed, unavailable):
            assert item.headers["cache-control"] == "no-store"
            assert item.headers["content-type"] == "application/problem+json"
        denied_auth = await client.get(PATH, headers={"Origin": "https://allowed.example.test"})
        assert denied_auth.headers["access-control-expose-headers"] == "WWW-Authenticate"
        blocked = await client.get(PATH, headers={"Origin": "https://other.example.test"})
        assert "access-control-allow-origin" not in blocked.headers

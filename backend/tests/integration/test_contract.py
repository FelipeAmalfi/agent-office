from pathlib import Path

import httpx
import pytest
import yaml

from app.config import Settings
from app.main import create_app

CONTRACT = Path(__file__).resolve().parents[3] / "contracts/openapi.yaml"


@pytest.mark.anyio
async def test_operational_health_matches_public_contract() -> None:
    spec = yaml.safe_load(CONTRACT.read_text(encoding="utf-8"))
    health = spec["paths"]["/health"]
    assert health["servers"] == [{"url": "http://localhost:8000"}]
    operation = health["get"]
    assert operation["security"] == []
    expected_header = operation["responses"]["200"]["headers"]["Cache-Control"]
    assert expected_header == {
        "required": True,
        "schema": {"type": "string", "const": "no-store"},
    }
    schema = operation["responses"]["200"]["content"]["application/json"]["schema"]
    assert schema["additionalProperties"] is False
    assert schema["required"] == ["status"]
    assert schema["properties"]["status"] == {"type": "string", "const": "ok"}

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app(Settings(expose_docs=True))),
        base_url="http://testserver",
    ) as client:
        response = await client.get("/health")
        assert response.status_code == 200
        assert response.json() == {"status": "ok"}
        assert response.headers["cache-control"] == "no-store"
        actual = (await client.get("/openapi.json")).json()
        actual_operation = actual["paths"]["/health"]["get"]
        assert actual_operation["operationId"] == operation["operationId"]
        actual_header = actual_operation["responses"]["200"]["headers"]["Cache-Control"]
        assert actual_header == expected_header
        actual_response = actual_operation["responses"]["200"]["content"]["application/json"][
            "schema"
        ]
        actual_schema = actual["components"]["schemas"][actual_response["$ref"].rsplit("/", 1)[1]]
        assert actual_schema["additionalProperties"] is False
        assert actual_schema["properties"]["status"]["const"] == "ok"


@pytest.mark.anyio
async def test_space_openapi_matches_canonical_and_only_actual_paths() -> None:
    spec = yaml.safe_load(CONTRACT.read_text(encoding="utf-8"))
    operation = spec["paths"]["/spaces/{spaceId}"]["get"]
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app(Settings(expose_docs=True), source={})),
        base_url="http://testserver",
    ) as client:
        actual = (await client.get("/openapi.json")).json()
    assert actual["info"]["version"] == spec["info"]["version"] == "0.3.0"
    assert set(actual["paths"]) == {
        "/health",
        "/api/v1/spaces/{spaceId}",
        "/api/v1/spaces/{spaceId}/runs/{runId}",
    }
    live = actual["paths"]["/api/v1/spaces/{spaceId}"]["get"]
    assert live["operationId"] == operation["operationId"] == "getSpace"
    assert live["security"] == operation["security"] == [{"bearerAuth": []}]
    assert live["parameters"] == operation["parameters"]
    assert (
        set(live["responses"]) == set(operation["responses"]) == {"200", "400", "401", "404", "503"}
    )
    for code, response in live["responses"].items():
        expected = operation["responses"][code]
        assert response["headers"]["Cache-Control"] == spec["components"]["headers"]["NoStore"]
        if code == "401":
            assert (
                response["headers"]["WWW-Authenticate"] == expected["headers"]["WWW-Authenticate"]
            )
        if code != "200":
            assert (
                response["content"]["application/problem+json"]["schema"]
                == (spec["components"]["schemas"]["SpaceProblem"])
            )
    assert actual["components"]["securitySchemes"]["bearerAuth"]["scheme"] == "bearer"
    for model in ("SpaceView", "BudgetView"):
        live_model = actual["components"]["schemas"][model]
        canonical_model = spec["components"]["schemas"][model]
        assert live_model["additionalProperties"] is False
        assert set(live_model["required"]) == set(canonical_model["required"])
        for prop, desc in canonical_model["properties"].items():
            assert all(live_model["properties"][prop][key] == value for key, value in desc.items())


@pytest.mark.anyio
async def test_run_openapi_matches_scoped_canonical_closed_projection() -> None:
    spec = yaml.safe_load(CONTRACT.read_text(encoding="utf-8"))
    operation = spec["paths"]["/spaces/{spaceId}/runs/{runId}"]["get"]
    assert "/runs/{runId}" not in spec["paths"]
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app(Settings(expose_docs=True), source={})),
        base_url="http://testserver",
    ) as client:
        actual = (await client.get("/openapi.json")).json()
    live = actual["paths"]["/api/v1/spaces/{spaceId}/runs/{runId}"]["get"]
    assert live["operationId"] == operation["operationId"] == "getRun"
    assert live["security"] == operation["security"] == [{"bearerAuth": []}]
    assert live["parameters"] == operation["parameters"]
    assert (
        set(live["responses"]) == set(operation["responses"]) == {"200", "400", "401", "404", "503"}
    )
    for code, response in live["responses"].items():
        assert response["headers"]["Cache-Control"] == spec["components"]["headers"]["NoStore"]
        if code == "401":
            assert (
                response["headers"]["WWW-Authenticate"]
                == operation["responses"][code]["headers"]["WWW-Authenticate"]
            )
        if code != "200":
            assert (
                response["content"]["application/problem+json"]["schema"]
                == spec["components"]["schemas"]["RunProblem"]
            )
    projection = actual["components"]["schemas"]["RunSnapshotView"]
    canonical = spec["components"]["schemas"]["RunSnapshotView"]
    assert projection["additionalProperties"] is False
    assert set(projection["required"]) == set(canonical["required"])
    assert set(projection["properties"]) == {
        "id",
        "spaceId",
        "status",
        "workflowVersion",
        "revision",
    }
    for name, schema in canonical["properties"].items():
        assert all(projection["properties"][name][key] == value for key, value in schema.items())

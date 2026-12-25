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

"""Read-only scoped Run transport. No global lookup, mutation, or provider calls."""

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse

from app.contexts.identity.application.authenticate import (
    AuthenticationDenied,
    AuthenticationUnavailable,
)
from app.contexts.runs.application.get_run_snapshot import RunSnapshotFailed, RunSnapshotUnavailable
from app.contexts.runs.domain.run import MAX_REVISION, RunId
from app.shared.http.protected import (
    NO_STORE_HEADERS,
    PROBLEM_SCHEMA,
    UUID4_PATTERN,
    bearer_token,
    problem,
    responses,
    unexpected_input,
)
from app.shared.kernel.identifiers import SpaceId

router = APIRouter(tags=["runs"])


class RunSnapshotView(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    id: Annotated[str, Field(pattern=UUID4_PATTERN)]
    spaceId: Annotated[str, Field(pattern=UUID4_PATTERN)]
    status: Literal["queued", "running", "completed", "failed", "canceled"]
    workflowVersion: Literal["synthetic-two-specialists@1"]
    revision: Annotated[int, Field(ge=0, le=MAX_REVISION)]


def _run_not_found() -> JSONResponse:
    return JSONResponse(
        {"type": "about:blank", "title": "Run unavailable", "status": 404, "code": "RUN_NOT_FOUND"},
        status_code=404,
        headers=NO_STORE_HEADERS,
        media_type="application/problem+json",
    )


def _run_responses() -> dict[int | str, dict[str, Any]]:
    result = responses()
    result[404] = {
        **result[404],
        "description": "Run unavailable",
        "content": {"application/problem+json": {"schema": PROBLEM_SCHEMA}},
    }
    return result


@router.get(
    "/api/v1/spaces/{spaceId}/runs/{runId}",
    response_model=RunSnapshotView,
    operation_id="getRun",
    responses=_run_responses(),
    openapi_extra={
        "security": [{"bearerAuth": []}],
        "parameters": [
            {
                "name": name,
                "in": "path",
                "required": True,
                "schema": {"type": "string", "pattern": UUID4_PATTERN},
            }
            for name in ("spaceId", "runId")
        ],
    },
)
async def get_run(request: Request) -> JSONResponse:
    token = bearer_token(request)
    if token is None:
        return problem(401)
    services = request.app.state.space_services
    if services is None:
        return problem(503)
    try:
        principal = await run_in_threadpool(services.authenticate.execute, token)
    except AuthenticationDenied:
        return problem(401)
    except AuthenticationUnavailable:
        return problem(503)
    try:
        space = SpaceId.parse(request.path_params["spaceId"])
        run = RunId.parse(request.path_params["runId"])
    except (TypeError, ValueError):
        return _run_not_found()
    if await unexpected_input(request):
        return problem(400)
    snapshot_service = request.app.state.run_snapshot_service
    if snapshot_service is None:
        return problem(503)
    try:
        snapshot = await run_in_threadpool(snapshot_service.execute, principal, space, run)
    except RunSnapshotUnavailable:
        return _run_not_found()
    except RunSnapshotFailed:
        return problem(503)
    view = RunSnapshotView(
        id=snapshot.scope.run.as_text(),
        spaceId=snapshot.scope.space.as_text(),
        status=snapshot.status.value,
        workflowVersion=snapshot.workflow.value,
        revision=snapshot.revision,
    )
    return JSONResponse(view.model_dump(), headers=NO_STORE_HEADERS)

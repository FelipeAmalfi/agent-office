"""Read a scoped projection through the application-owned, read-only authority port."""

from dataclasses import dataclass, field

from app.contexts.identity.domain.principal import Principal
from app.contexts.runs.application.ports.run_snapshots import RunReadSnapshot, RunSnapshotReader
from app.contexts.runs.domain.run import (
    MAX_REVISION,
    RunId,
    RunScope,
    RunStatus,
    Workflow,
    bounded,
    copy_scope,
)
from app.shared.kernel.identifiers import SpaceId


class RunSnapshotUnavailable(Exception):
    def __init__(self) -> None:
        super().__init__("Run unavailable")


class RunSnapshotFailed(Exception):
    def __init__(self) -> None:
        super().__init__("Service unavailable")


_MIN_REVISION = {
    RunStatus.QUEUED: 0,
    RunStatus.RUNNING: 1,
    RunStatus.COMPLETED: 3,
    RunStatus.FAILED: 2,
    RunStatus.CANCELED: 1,
}


def _checked_projection(found: RunReadSnapshot, expected: RunScope) -> RunReadSnapshot:
    if type(found) is not RunReadSnapshot:
        raise ValueError("Invalid snapshot")
    scope = copy_scope(found.scope)
    if scope != expected:
        raise RunSnapshotUnavailable()
    if type(found.status) is not RunStatus or found.workflow is not Workflow.TWO_SPECIALISTS:
        raise ValueError("Invalid snapshot")
    bounded(found.revision, MAX_REVISION, _MIN_REVISION[found.status])
    if found.status is RunStatus.QUEUED and found.revision != 0:
        raise ValueError("Invalid snapshot")
    return RunReadSnapshot(scope, found.status, found.workflow, found.revision)


@dataclass(frozen=True, slots=True)
class GetRunSnapshot:
    reader: RunSnapshotReader = field(repr=False)

    def execute(self, principal: Principal, space: SpaceId, run: RunId) -> RunReadSnapshot:
        try:
            if type(principal) is not Principal:
                raise ValueError("Invalid principal")
            scope = RunScope(Principal(principal.id).id, space, run)
            found = self.reader.read(copy_scope(scope))
        except Exception:
            failed = True
        else:
            failed = False
        if failed:
            raise RunSnapshotFailed() from None
        if found is None:
            raise RunSnapshotUnavailable()
        try:
            return _checked_projection(found, scope)
        except RunSnapshotUnavailable:
            denied = True
        except Exception:
            denied = False
        if denied:
            raise RunSnapshotUnavailable() from None
        raise RunSnapshotFailed() from None

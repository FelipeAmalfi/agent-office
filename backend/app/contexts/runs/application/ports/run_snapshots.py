"""Application-owned projection and read-only scoped snapshot port."""

from dataclasses import dataclass, field
from typing import Protocol

from app.contexts.runs.domain.run import RunScope, RunStatus, Workflow


@dataclass(frozen=True, slots=True)
class RunReadSnapshot:
    scope: RunScope = field(repr=False)
    status: RunStatus
    workflow: Workflow
    revision: int


class RunSnapshotReader(Protocol):
    def read(self, scope: RunScope) -> RunReadSnapshot | None: ...

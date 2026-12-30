"""Pure, immutable state machine; no clock, persistence or external execution."""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from enum import StrEnum

from app.shared.kernel.identifiers import PrincipalId, SpaceId, _OpaqueId

MAX_TIME = 2**53 - 1
MAX_LEASE = 300
MAX_REVISION = 2**31 - 1


class RunConflict(Exception):
    def __init__(self) -> None:
        super().__init__("Run conflict")


def bounded(value: int, maximum: int, minimum: int = 0) -> int:
    if type(value) is not int or not minimum <= value <= maximum:
        raise ValueError("Invalid run value")
    return value


@dataclass(frozen=True, slots=True)
class RunId(_OpaqueId):
    """Opaque identifier, never an authorization proof."""


@dataclass(frozen=True, slots=True)
class WorkerId(_OpaqueId):
    """Opaque synthetic worker identity supplied by a future trusted boundary."""


class Workflow(StrEnum):
    TWO_SPECIALISTS = "synthetic-two-specialists@1"


class RunStatus(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELED = "canceled"


class Task(StrEnum):
    RESEARCH = "research"
    ANALYSIS = "analysis"


class EvidenceKind(StrEnum):
    RESEARCH_FIXTURE = "research-fixture"
    ANALYSIS_FIXTURE = "analysis-fixture"


@dataclass(frozen=True, slots=True)
class Evidence:
    task: Task
    kind: EvidenceKind

    def __post_init__(self) -> None:
        if not (
            (self.task is Task.RESEARCH and self.kind is EvidenceKind.RESEARCH_FIXTURE)
            or (self.task is Task.ANALYSIS and self.kind is EvidenceKind.ANALYSIS_FIXTURE)
        ):
            raise ValueError("Invalid run evidence")


@dataclass(frozen=True, slots=True)
class RunScope:
    principal: PrincipalId = field(repr=False)
    space: SpaceId = field(repr=False)
    run: RunId = field(repr=False)

    def __post_init__(self) -> None:
        if (
            type(self.principal) is not PrincipalId
            or type(self.space) is not SpaceId
            or type(self.run) is not RunId
        ):
            raise ValueError("Invalid run scope")
        object.__setattr__(self, "principal", PrincipalId(self.principal.value))
        object.__setattr__(self, "space", SpaceId(self.space.value))
        object.__setattr__(self, "run", RunId(self.run.value))


def copy_scope(scope: RunScope) -> RunScope:
    if type(scope) is not RunScope:
        raise ValueError("Invalid run scope")
    return RunScope(scope.principal, scope.space, scope.run)


@dataclass(frozen=True, slots=True)
class Lease:
    owner: WorkerId = field(repr=False)
    fence: int
    expires_at: int

    def __post_init__(self) -> None:
        if type(self.owner) is not WorkerId:
            raise ValueError("Invalid lease owner")
        object.__setattr__(self, "owner", WorkerId(self.owner.value))
        bounded(self.fence, MAX_REVISION, 1)
        bounded(self.expires_at, MAX_TIME, 1)


@dataclass(frozen=True, slots=True)
class Run:
    scope: RunScope = field(repr=False)
    workflow: Workflow
    deadline: int
    status: RunStatus = RunStatus.QUEUED
    revision: int = 0
    fence: int = 0
    lease: Lease | None = field(default=None, repr=False)
    evidence: tuple[Evidence, ...] = ()

    def __post_init__(self) -> None:
        object.__setattr__(self, "scope", copy_scope(self.scope))
        if self.workflow is not Workflow.TWO_SPECIALISTS or not any(
            self.status is status for status in RunStatus
        ):
            raise ValueError("Invalid run state")
        bounded(self.deadline, MAX_TIME, 1)
        bounded(self.revision, MAX_REVISION)
        bounded(self.fence, MAX_REVISION)
        if type(self.evidence) is not tuple or len(self.evidence) > 2:
            raise ValueError("Invalid run evidence")
        items: list[Evidence] = []
        tasks = (Task.RESEARCH, Task.ANALYSIS)
        for index, item in enumerate(self.evidence):
            if type(item) is not Evidence or item.task is not tasks[index]:
                raise ValueError("Invalid run evidence")
            items.append(Evidence(item.task, item.kind))
        object.__setattr__(self, "evidence", tuple(items))
        count = len(items)
        # One revision per successful claim (fence), committed evidence, and
        # explicit failed/canceled transition. No other operation mutates state.
        terminal_increment = int(
            self.status is RunStatus.FAILED or self.status is RunStatus.CANCELED
        )
        if self.revision != self.fence + count + terminal_increment:
            raise ValueError("Invalid run revision")
        if self.status is RunStatus.QUEUED:
            valid = self.revision == 0 and self.fence == 0 and count == 0
        elif self.status is RunStatus.RUNNING:
            valid = self.fence >= 1 and count < 2
        elif self.status is RunStatus.COMPLETED:
            valid = self.fence >= 1 and count == 2
        elif self.status is RunStatus.FAILED:
            valid = self.fence >= 1 and count < 2
        else:  # canceled
            valid = (
                count < 2
                and self.revision > self.fence + count
                and (self.fence > 0 or (count == 0 and self.revision == 1))
            )
        if not valid:
            raise ValueError("Invalid run state")
        if self.status is RunStatus.RUNNING:
            if type(self.lease) is not Lease:
                raise ValueError("Invalid run lease")
            lease = Lease(self.lease.owner, self.lease.fence, self.lease.expires_at)
            if lease.fence != self.fence or lease.expires_at > self.deadline:
                raise ValueError("Invalid run lease")
            object.__setattr__(self, "lease", lease)
        elif self.lease is not None:
            raise ValueError("Invalid run lease")

    @classmethod
    def create(cls, scope: RunScope, workflow: Workflow, deadline: int, now: int) -> Run:
        bounded(now, MAX_TIME)
        bounded(deadline, MAX_TIME, 1)
        if now >= deadline:
            raise RunConflict()
        return cls(scope, workflow, deadline)

    def _check_revision(self, expected: int) -> None:
        bounded(expected, MAX_REVISION)
        if expected != self.revision or self.revision >= MAX_REVISION:
            raise RunConflict()

    def _check_live(self, now: int) -> None:
        bounded(now, MAX_TIME)
        if now >= self.deadline:
            raise RunConflict()

    def claim(self, owner: WorkerId, expected: int, now: int, duration: int) -> Run:
        current = copy_run(self)
        current._check_revision(expected)
        current._check_live(now)
        bounded(duration, MAX_LEASE, 1)
        if current.status not in (RunStatus.QUEUED, RunStatus.RUNNING):
            raise RunConflict()
        if current.lease is not None and now < current.lease.expires_at:
            raise RunConflict()
        if current.fence >= MAX_REVISION:
            raise RunConflict()
        fence = current.fence + 1
        return replace(
            current,
            status=RunStatus.RUNNING,
            revision=current.revision + 1,
            fence=fence,
            lease=Lease(owner, fence, min(now + duration, current.deadline)),
        )

    def _check_worker(self, owner: WorkerId, fence: int, expected: int, now: int) -> None:
        self._check_revision(expected)
        self._check_live(now)
        bounded(fence, MAX_REVISION, 1)
        if type(owner) is not WorkerId:
            raise ValueError("Invalid worker")
        owner = WorkerId(owner.value)
        if (
            self.status is not RunStatus.RUNNING
            or self.lease is None
            or self.lease.owner != owner
            or self.fence != fence
            or now >= self.lease.expires_at
        ):
            raise RunConflict()

    def advance(
        self, owner: WorkerId, fence: int, expected: int, now: int, evidence: Evidence
    ) -> Run:
        current = copy_run(self)
        current._check_worker(owner, fence, expected, now)
        if type(evidence) is not Evidence:
            raise ValueError("Invalid run evidence")
        evidence = Evidence(evidence.task, evidence.kind)
        expected_task = (Task.RESEARCH, Task.ANALYSIS)[len(current.evidence)]
        if evidence.task is not expected_task:
            raise RunConflict()
        complete = expected_task is Task.ANALYSIS
        return replace(
            current,
            evidence=(*current.evidence, evidence),
            revision=current.revision + 1,
            status=RunStatus.COMPLETED if complete else RunStatus.RUNNING,
            lease=None if complete else current.lease,
        )

    def fail(self, owner: WorkerId, fence: int, expected: int, now: int) -> Run:
        current = copy_run(self)
        current._check_worker(owner, fence, expected, now)
        return replace(current, revision=current.revision + 1, status=RunStatus.FAILED, lease=None)

    def cancel(self, expected: int, now: int) -> Run:
        current = copy_run(self)
        current._check_revision(expected)
        bounded(now, MAX_TIME)
        # An expired queued/running run may still be cancelled; this cannot commit evidence.
        if current.status not in (RunStatus.QUEUED, RunStatus.RUNNING):
            raise RunConflict()
        return replace(
            current, revision=current.revision + 1, status=RunStatus.CANCELED, lease=None
        )


def copy_run(run: Run) -> Run:
    if type(run) is not Run:
        raise ValueError("Invalid run snapshot")
    return Run(
        run.scope,
        run.workflow,
        run.deadline,
        run.status,
        run.revision,
        run.fence,
        run.lease,
        run.evidence,
    )

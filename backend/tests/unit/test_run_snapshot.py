"""BDD S2/S3/S6: scoped immutable snapshot and generic failures."""

from dataclasses import replace
from typing import cast
from unittest.mock import Mock

import pytest

from app.contexts.identity.domain.principal import Principal
from app.contexts.runs.application.get_run_snapshot import (
    GetRunSnapshot,
    RunSnapshotFailed,
    RunSnapshotUnavailable,
)
from app.contexts.runs.application.ports.run_snapshots import RunReadSnapshot
from app.contexts.runs.domain.run import MAX_REVISION, RunId, RunScope, RunStatus, Workflow
from app.shared.kernel.identifiers import PrincipalId, SpaceId

PRINCIPAL = Principal(PrincipalId.parse("11111111-1111-4111-8111-111111111111"))
SPACE = SpaceId.parse("22222222-2222-4222-8222-222222222222")
RUN = RunId.parse("33333333-3333-4333-8333-333333333333")
SCOPE = RunScope(PRINCIPAL.id, SPACE, RUN)
FOREIGN = "44444444-4444-4444-8444-444444444444"


def snapshot(status: RunStatus = RunStatus.QUEUED, revision: int = 0) -> RunReadSnapshot:
    return RunReadSnapshot(SCOPE, status, Workflow.TWO_SPECIALISTS, revision)


@pytest.mark.parametrize(
    ("status", "revision"),
    [
        (RunStatus.QUEUED, 0),
        (RunStatus.RUNNING, 1),
        (RunStatus.COMPLETED, 3),
        (RunStatus.FAILED, 2),
        (RunStatus.CANCELED, 1),
        (RunStatus.RUNNING, MAX_REVISION),
    ],
)
def test_snapshot_valid_minimal_projection_is_defensively_copied(
    status: RunStatus, revision: int
) -> None:
    original = snapshot(status, revision)
    reader = Mock()
    reader.read.return_value = original
    result = GetRunSnapshot(reader).execute(PRINCIPAL, SPACE, RUN)
    assert result == original and result is not original and result.scope is not original.scope
    reader.read.assert_called_once_with(SCOPE)
    assert reader.read.call_args.args[0] is not SCOPE
    object.__setattr__(original, "revision", 123)
    assert result.revision == revision


@pytest.mark.parametrize("field", ["principal", "space", "run"])
def test_foreign_scope_is_unavailable_even_if_other_fields_corrupt(field: str) -> None:
    # Given a safely identifiable foreign tuple, return generic 404-class denial.
    values = {
        "principal": PrincipalId.parse(FOREIGN),
        "space": SpaceId.parse(FOREIGN),
        "run": RunId.parse(FOREIGN),
    }
    original = snapshot()
    object.__setattr__(original, "scope", replace(SCOPE, **{field: values[field]}))
    object.__setattr__(original, "revision", "corrupt")
    reader = Mock()
    reader.read.return_value = original
    with pytest.raises(RunSnapshotUnavailable, match="^Run unavailable$"):
        GetRunSnapshot(reader).execute(PRINCIPAL, SPACE, RUN)


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("scope", None),
        ("status", "queued"),
        ("workflow", "synthetic-two-specialists@1"),
        ("revision", True),
        ("revision", 0.0),
        ("revision", -1),
        ("revision", MAX_REVISION + 1),
        ("revision", 1),
        ("status", RunStatus.RUNNING),
        ("status", RunStatus.COMPLETED),
        ("status", RunStatus.FAILED),
        ("status", RunStatus.CANCELED),
    ],
)
def test_corrupt_projection_is_generic_failure(field: str, value: object) -> None:
    original = snapshot()
    object.__setattr__(original, field, value)
    reader = Mock()
    reader.read.return_value = original
    with pytest.raises(RunSnapshotFailed, match="^Service unavailable$") as caught:
        GetRunSnapshot(reader).execute(PRINCIPAL, SPACE, RUN)
    assert caught.value.__cause__ is None and caught.value.__context__ is None


@pytest.mark.parametrize("result", [False, {}, object()])
def test_malformed_port_result_rejected(result: object) -> None:
    reader = Mock()
    reader.read.return_value = result
    with pytest.raises(RunSnapshotFailed, match="^Service unavailable$"):
        GetRunSnapshot(reader).execute(PRINCIPAL, SPACE, RUN)


def test_missing_and_operational_fault_are_distinct_without_detail() -> None:
    reader = Mock()
    reader.read.return_value = None
    with pytest.raises(RunSnapshotUnavailable, match="^Run unavailable$"):
        GetRunSnapshot(reader).execute(PRINCIPAL, SPACE, RUN)
    reader.read.side_effect = RuntimeError("synthetic-private-detail")
    with pytest.raises(RunSnapshotFailed, match="^Service unavailable$") as caught:
        GetRunSnapshot(reader).execute(PRINCIPAL, SPACE, RUN)
    assert caught.value.__context__ is None


def test_invalid_principal_never_invokes_port() -> None:
    reader = Mock()
    with pytest.raises(RunSnapshotFailed, match="^Service unavailable$"):
        GetRunSnapshot(reader).execute(cast(Principal, object()), SPACE, RUN)
    reader.read.assert_not_called()


def test_port_exception_even_if_named_unavailable_is_operational() -> None:
    reader = Mock()
    reader.read.side_effect = RunSnapshotUnavailable()
    with pytest.raises(RunSnapshotFailed, match="^Service unavailable$"):
        GetRunSnapshot(reader).execute(PRINCIPAL, SPACE, RUN)

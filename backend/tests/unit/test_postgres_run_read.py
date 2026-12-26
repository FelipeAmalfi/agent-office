"""Supplementary adapter boundary checks; synthetic rows are not real PostgreSQL proof."""

from unittest.mock import patch

import pytest

from app.contexts.runs.adapters.postgres_run_read import PostgresRunReadRepository
from app.contexts.runs.domain.run import RunId, RunScope, RunStatus, Workflow
from app.shared.infrastructure.postgres.read_transaction import PersistenceUnavailable
from app.shared.kernel.identifiers import PrincipalId, SpaceId

SCOPE = RunScope(
    PrincipalId.parse("11111111-1111-4111-8111-111111111111"),
    SpaceId.parse("22222222-2222-4222-8222-222222222222"),
    RunId.parse("33333333-3333-4333-8333-333333333333"),
)
ROW = (
    SCOPE.principal.value,
    SCOPE.space.value,
    SCOPE.run.value,
    "running",
    "synthetic-two-specialists@1",
    1,
)


def test_exact_tuple_single_select_and_foreign_scope_unavailable() -> None:
    # Given projection query result, then only exact scope and known fields are mapped.
    repo = PostgresRunReadRepository("synthetic configuration")
    with patch(
        "app.contexts.runs.adapters.postgres_run_read.fetch_read_only", return_value=ROW
    ) as fetch:
        result = repo.read(SCOPE)
        assert result is not None
        assert result.scope == SCOPE and result.status is RunStatus.RUNNING
        assert result.workflow is Workflow.TWO_SPECIALISTS and result.revision == 1
        fetch.assert_called_once()
        query = fetch.call_args.args[1]
        assert fetch.call_args.args[2] == (
            SCOPE.principal.value,
            SCOPE.space.value,
            SCOPE.run.value,
        )
        assert query.count("SELECT") == 1 and "FOR UPDATE" not in query
        assert "m.status = 'active'" in query and "g.allow_read IS TRUE" in query
        fetch.return_value = (SCOPE.space.value, *ROW[1:3], object(), object(), object())
        assert repo.read(SCOPE) is None
        fetch.return_value = None
        assert repo.read(SCOPE) is None


@pytest.mark.parametrize(
    "row", [False, ROW[:5], (*ROW[:3], "invalid", *ROW[4:]), (*ROW[:5], True), ("bad", *ROW[1:])]
)
def test_structural_corrupt_row_sanitized(row: object) -> None:
    with patch("app.contexts.runs.adapters.postgres_run_read.fetch_read_only", return_value=row):
        with pytest.raises(PersistenceUnavailable, match="^Persistence unavailable$") as caught:
            PostgresRunReadRepository("synthetic configuration").read(SCOPE)
        assert caught.value.__context__ is None

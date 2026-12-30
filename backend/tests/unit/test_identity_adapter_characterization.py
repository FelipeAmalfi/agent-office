"""AO022 pre-split characterization of actual binding and Space read behavior."""

from unittest.mock import patch

import pytest

from app.contexts.identity.adapters.postgres_subject_binding import PostgresSubjectBindingRepository
from app.contexts.identity.domain.federated_identity import FederatedSubject
from app.contexts.spaces.adapters.postgres_space_read import PostgresSpaceReadRepository
from app.shared.infrastructure.postgres.read_transaction import PersistenceUnavailable
from app.shared.kernel.identifiers import PrincipalId, SpaceId

PRINCIPAL = PrincipalId.parse("11111111-1111-4111-8111-111111111111")
SPACE = SpaceId.parse("22222222-2222-4222-8222-222222222222")
OTHER = PrincipalId.parse("33333333-3333-4333-8333-333333333333")
SUBJECT = FederatedSubject("https://issuer.example.test", "synthetic")
BINDING = (SUBJECT.issuer, SUBJECT.subject, PRINCIPAL.value, True)
SPACE_ROW = (
    SPACE.value,
    "Space fixture",
    "BRL",
    0,
    PRINCIPAL.value,
    SPACE.value,
    "active",
    "owner",
)


def test_binding_query_exact_tuple_and_defensive_mapping() -> None:
    repo = PostgresSubjectBindingRepository("synthetic connection")
    with patch(
        "app.contexts.identity.adapters.postgres_subject_binding.fetch_read_only",
        return_value=BINDING,
    ) as query:
        result = repo.find_binding(SUBJECT)
        assert result is not None and result.subject == SUBJECT and result.subject is not SUBJECT
        assert result.principal_id == PRINCIPAL and result.active is True
        query.assert_called_once()
        assert query.call_args.args[0] == "synthetic connection"
        assert query.call_args.args[2] == (SUBJECT.issuer, SUBJECT.subject)
        assert " ".join(query.call_args.args[1].split()) == (
            "SELECT issuer, subject, principal_id, active FROM agent_office.subject_binding "
            "WHERE issuer = %s AND subject = %s AND active IS TRUE"
        )
        assert "synthetic connection" not in repr(repo)


@pytest.mark.parametrize(
    "row",
    [
        None,
        BINDING[:3],
        (*BINDING[:3], False),
        (*BINDING[:3], 1),
        ("https://other.example.test", *BINDING[1:]),
        ("bad", *BINDING[1:]),
        (BINDING[0], "other", *BINDING[2:]),
        (*BINDING[:2], "bad", True),
    ],
)
def test_binding_corrupt_inactive_or_foreign_result_is_none(row: object) -> None:
    with patch(
        "app.contexts.identity.adapters.postgres_subject_binding.fetch_read_only", return_value=row
    ):
        assert (
            PostgresSubjectBindingRepository("synthetic connection").find_binding(SUBJECT) is None
        )


def test_space_query_exact_tuple_and_defensive_mapping() -> None:
    repo = PostgresSpaceReadRepository("synthetic connection")
    with patch(
        "app.contexts.spaces.adapters.postgres_space_read.fetch_read_only", return_value=SPACE_ROW
    ) as query:
        found = repo.find_access_snapshot(PRINCIPAL, SPACE)
        assert found is not None and found.space.id == SPACE
        assert found.membership.principal_id == PRINCIPAL
        assert found.space.display_name == "Space fixture" and found.space.budget.limit_minor == 0
        query.assert_called_once()
        assert query.call_args.args[0] == "synthetic connection"
        assert query.call_args.args[2] == (PRINCIPAL.value, SPACE.value)
        assert " ".join(query.call_args.args[1].split()) == (
            "SELECT s.id, s.display_name, s.currency, s.limit_minor, "
            "m.principal_id, m.space_id, m.status, m.role "
            "FROM agent_office.space_membership AS m "
            "JOIN agent_office.space AS s ON s.id = m.space_id "
            "WHERE m.principal_id = %s AND m.space_id = %s AND m.status = 'active'"
        )


@pytest.mark.parametrize(
    "row",
    [
        None,
        SPACE_ROW[:7],
        (*SPACE_ROW[:4], OTHER.value, *SPACE_ROW[5:]),
        (*SPACE_ROW[:6], "revoked", "owner"),
        (*SPACE_ROW[:3], -1, *SPACE_ROW[4:]),
        (*SPACE_ROW[:2], "other", *SPACE_ROW[3:]),
    ],
)
def test_space_corrupt_inactive_or_foreign_result_is_none(row: object) -> None:
    with patch(
        "app.contexts.spaces.adapters.postgres_space_read.fetch_read_only", return_value=row
    ):
        assert (
            PostgresSpaceReadRepository("synthetic connection").find_access_snapshot(
                PRINCIPAL, SPACE
            )
            is None
        )


def test_both_adapter_methods_preserve_sanitized_operational_error() -> None:
    error = PersistenceUnavailable()
    with patch(
        "app.contexts.identity.adapters.postgres_subject_binding.fetch_read_only", side_effect=error
    ):
        with pytest.raises(PersistenceUnavailable, match="^Persistence unavailable$"):
            PostgresSubjectBindingRepository("synthetic connection").find_binding(SUBJECT)
    with patch(
        "app.contexts.spaces.adapters.postgres_space_read.fetch_read_only", side_effect=error
    ):
        with pytest.raises(PersistenceUnavailable, match="^Persistence unavailable$"):
            PostgresSpaceReadRepository("synthetic connection").find_access_snapshot(
                PRINCIPAL, SPACE
            )

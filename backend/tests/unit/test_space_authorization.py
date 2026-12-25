from dataclasses import dataclass, field
from typing import cast

import pytest

from app.application.get_space import GetSpace, SpaceLookupFailed, SpaceUnavailable
from app.application.ports.spaces import SpaceAccessSnapshot
from app.domain.authorization import can_read_space
from app.domain.budget import BudgetPreference, Currency
from app.domain.identifiers import PrincipalId, SpaceId
from app.domain.identity import MembershipRole, MembershipStatus, Principal, SpaceMembership
from app.domain.space import Space

ALICE = PrincipalId.parse("11111111-1111-4111-8111-111111111111")
BOB = PrincipalId.parse("22222222-2222-4222-8222-222222222222")
A = SpaceId.parse("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
B = SpaceId.parse("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")
SPACE_A = Space(A, "Synthetic A", BudgetPreference(Currency.BRL, 2000))
SPACE_B = Space(B, "Synthetic B", BudgetPreference(Currency.USD, 3000))


def membership(
    actor: PrincipalId, space: SpaceId, status: MembershipStatus = MembershipStatus.ACTIVE
) -> SpaceMembership:
    return SpaceMembership(actor, space, status, MembershipRole.MEMBER)


@dataclass
class MemoryFixture:
    """Non-production fixture; no network, persistence or authentication."""

    snapshots: dict[tuple[PrincipalId, SpaceId], SpaceAccessSnapshot] = field(default_factory=dict)
    calls: list[tuple[PrincipalId, SpaceId]] = field(default_factory=list)

    def find_access_snapshot(
        self, principal_id: PrincipalId, space_id: SpaceId
    ) -> SpaceAccessSnapshot | None:
        self.calls.append((principal_id, space_id))
        return self.snapshots.get((principal_id, space_id))


def populated_repo() -> MemoryFixture:
    return MemoryFixture(
        {
            (ALICE, A): SpaceAccessSnapshot(SPACE_A, membership(ALICE, A)),
            (BOB, B): SpaceAccessSnapshot(SPACE_B, membership(BOB, B)),
        }
    )


@pytest.mark.parametrize(
    ("principal", "target", "grant"),
    [
        (None, A, membership(ALICE, A)),
        (Principal(ALICE), A, None),
        (Principal(BOB), A, membership(ALICE, A)),
        (Principal(ALICE), B, membership(ALICE, A)),
        (Principal(ALICE), A, membership(ALICE, A, MembershipStatus.REVOKED)),
    ],
)
def test_policy_denies_missing_mismatched_or_revoked_membership(
    principal: Principal | None, target: SpaceId, grant: SpaceMembership | None
) -> None:
    assert can_read_space(principal, target, grant) is False


@pytest.mark.parametrize("role", [MembershipRole.MEMBER, MembershipRole.OWNER])
def test_policy_only_allows_exact_active_membership(role: MembershipRole) -> None:
    grant = SpaceMembership(ALICE, A, MembershipStatus.ACTIVE, role)
    assert can_read_space(Principal(ALICE), A, grant) is True


@pytest.mark.parametrize(
    ("attribute", "invalid_value"),
    [("role", "admin"), ("principal_id", ALICE.as_text()), ("space_id", A.as_text())],
)
def test_corrupted_repo_membership_is_denied(attribute: str, invalid_value: object) -> None:
    grant = membership(ALICE, A)
    # Simulate an adapter violating the domain contract after construction.
    object.__setattr__(grant, attribute, invalid_value)
    repo = MemoryFixture({(ALICE, A): SpaceAccessSnapshot(SPACE_A, grant)})
    with pytest.raises(SpaceUnavailable, match="^Space unavailable$"):
        GetSpace(repo).execute(Principal(ALICE), A)


def test_use_case_reads_only_requested_space_for_trusted_principal() -> None:
    repo = populated_repo()
    assert GetSpace(repo).execute(Principal(ALICE), A) == SPACE_A
    assert repo.calls == [(ALICE, A)]


@pytest.mark.parametrize("principal", [None, ALICE, "raw-client-id"])
def test_no_lookup_without_trusted_principal(principal: object) -> None:
    repo = populated_repo()
    with pytest.raises(SpaceUnavailable, match="^Space unavailable$"):
        GetSpace(repo).execute(cast(Principal | None, principal), A)
    assert repo.calls == []


def test_no_lookup_with_wrong_identifier_type() -> None:
    repo = populated_repo()
    with pytest.raises(SpaceUnavailable, match="^Space unavailable$"):
        GetSpace(repo).execute(Principal(ALICE), cast(SpaceId, ALICE))
    assert repo.calls == []


@pytest.mark.parametrize(
    ("actor", "target"),
    [
        (ALICE, B),  # another Space exists, but caller has no membership
        (BOB, A),  # same Space, wrong actor
        (BOB, SpaceId.parse("cccccccc-cccc-4ccc-8ccc-cccccccccccc")),
    ],
)
def test_missing_cross_actor_and_cross_space_have_same_denial(
    actor: PrincipalId, target: SpaceId
) -> None:
    repo = populated_repo()
    with pytest.raises(SpaceUnavailable) as denied:
        GetSpace(repo).execute(Principal(actor), target)
    assert str(denied.value) == "Space unavailable"
    assert repo.calls == [(actor, target)]


def test_revocation_is_rechecked_each_read_without_caching_grant() -> None:
    repo = populated_repo()
    service = GetSpace(repo)
    assert service.execute(Principal(ALICE), A) == SPACE_A
    repo.snapshots[(ALICE, A)] = SpaceAccessSnapshot(
        SPACE_A, membership(ALICE, A, MembershipStatus.REVOKED)
    )
    with pytest.raises(SpaceUnavailable, match="^Space unavailable$"):
        service.execute(Principal(ALICE), A)
    assert repo.calls == [(ALICE, A), (ALICE, A)]


@pytest.mark.parametrize(
    "snapshot",
    [
        SpaceAccessSnapshot(SPACE_A, membership(BOB, A)),
        SpaceAccessSnapshot(SPACE_A, membership(ALICE, B)),
        SpaceAccessSnapshot(SPACE_B, membership(ALICE, A)),
        SpaceAccessSnapshot(SPACE_A, membership(ALICE, A, MembershipStatus.REVOKED)),
        SpaceAccessSnapshot(SPACE_A, cast(SpaceMembership, None)),
        SpaceAccessSnapshot(cast(Space, None), membership(ALICE, A)),
    ],
)
def test_malformed_or_wrong_scope_repo_snapshot_fails_closed(snapshot: SpaceAccessSnapshot) -> None:
    repo = MemoryFixture({(ALICE, A): snapshot})
    with pytest.raises(SpaceUnavailable, match="^Space unavailable$"):
        GetSpace(repo).execute(Principal(ALICE), A)
    assert repo.calls == [(ALICE, A)]


def test_repository_failure_raises_sanitized_operational_error() -> None:
    class FailedRepo:
        def find_access_snapshot(
            self, principal_id: PrincipalId, space_id: SpaceId
        ) -> SpaceAccessSnapshot | None:
            raise RuntimeError("synthetic exception containing private data")

    with pytest.raises(SpaceLookupFailed) as error:
        GetSpace(FailedRepo()).execute(Principal(ALICE), A)
    assert str(error.value) == "Space lookup failed"
    assert error.value.__cause__ is None
    assert error.value.__context__ is None
    assert error.value.__suppress_context__

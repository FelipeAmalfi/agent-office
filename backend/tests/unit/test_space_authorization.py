from dataclasses import dataclass, field
from typing import cast

import pytest

from app.contexts.identity.domain.principal import Principal
from app.contexts.spaces.application.get_space import GetSpace, SpaceLookupFailed, SpaceUnavailable
from app.contexts.spaces.application.ports.spaces import SpaceAccessSnapshot
from app.contexts.spaces.domain.authorization import can_read_space
from app.contexts.spaces.domain.budget import BudgetPreference, Currency
from app.contexts.spaces.domain.membership import MembershipRole, MembershipStatus, SpaceMembership
from app.contexts.spaces.domain.space import Space
from app.shared.kernel.identifiers import PrincipalId, SpaceId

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


class EqualityTrap:
    def __eq__(self, other: object) -> bool:
        raise AssertionError("Malformed value must not participate in equality")


def fresh_snapshot() -> SpaceAccessSnapshot:
    return SpaceAccessSnapshot(
        Space(A, "Synthetic mutable-by-reflection fixture", BudgetPreference(Currency.BRL, 25)),
        membership(ALICE, A),
    )


@pytest.mark.parametrize(
    ("target", "attribute", "invalid_value"),
    [
        ("space", "display_name", ""),
        ("space", "display_name", "unsafe\nname"),
        ("space", "display_name", EqualityTrap()),
        ("budget", "currency", "BRL"),
        ("budget", "limit_minor", True),
        ("budget", "limit_minor", -1),
        ("budget", "limit_minor", 2**63),
        ("budget", "limit_minor", EqualityTrap()),
        ("space_id", "value", EqualityTrap()),
        ("space_uuid", "int", EqualityTrap()),
        ("space_uuid", "int", 0),
        ("actor_id", "value", EqualityTrap()),
        ("actor_uuid", "int", True),
        ("grant_space_uuid", "int", -1),
    ],
)
def test_corrupted_nested_snapshot_values_are_rejected(
    target: str, attribute: str, invalid_value: object
) -> None:
    snapshot = fresh_snapshot()
    targets = {
        "space": snapshot.space,
        "budget": snapshot.space.budget,
        "space_id": snapshot.space.id,
        "space_uuid": snapshot.space.id.value,
        "actor_id": snapshot.membership.principal_id,
        "actor_uuid": snapshot.membership.principal_id.value,
        "grant_space_uuid": snapshot.membership.space_id.value,
    }
    object.__setattr__(targets[target], attribute, invalid_value)
    repo = MemoryFixture({(ALICE, A): snapshot})
    with pytest.raises(SpaceUnavailable) as error:
        GetSpace(repo).execute(Principal(ALICE), A)
    assert str(error.value) == "Space unavailable"
    assert error.value.__context__ is None


@pytest.mark.parametrize(
    ("target", "attribute"),
    [
        ("snapshot", "membership"),
        ("snapshot", "space"),
        ("space", "id"),
        ("space", "display_name"),
        ("space", "budget"),
        ("budget", "currency"),
        ("budget", "limit_minor"),
        ("space_id", "value"),
        ("space_uuid", "int"),
        ("grant", "principal_id"),
        ("grant", "status"),
        ("grant", "role"),
        ("grant_space_id", "value"),
    ],
)
def test_missing_snapshot_slots_are_sanitized(target: str, attribute: str) -> None:
    snapshot = fresh_snapshot()
    targets = {
        "snapshot": snapshot,
        "space": snapshot.space,
        "budget": snapshot.space.budget,
        "space_id": snapshot.space.id,
        "space_uuid": snapshot.space.id.value,
        "grant": snapshot.membership,
        "grant_space_id": snapshot.membership.space_id,
    }
    object.__delattr__(targets[target], attribute)
    repo = MemoryFixture({(ALICE, A): snapshot})
    with pytest.raises(SpaceUnavailable) as error:
        GetSpace(repo).execute(Principal(ALICE), A)
    assert str(error.value) == "Space unavailable"
    assert error.value.__context__ is None


@pytest.mark.parametrize("malformed", ["principal", "principal_uuid", "target_uuid"])
def test_malformed_request_values_not_passed_to_repository(malformed: str) -> None:
    principal = Principal(ALICE)
    target = SpaceId(A.value)
    if malformed == "principal":
        object.__delattr__(principal, "id")
    elif malformed == "principal_uuid":
        object.__setattr__(principal.id.value, "int", EqualityTrap())
    else:
        object.__delattr__(target.value, "int")
    repo = populated_repo()
    with pytest.raises(SpaceUnavailable) as error:
        GetSpace(repo).execute(principal, target)
    assert str(error.value) == "Space unavailable"
    assert error.value.__context__ is None
    assert not repo.calls


def test_returned_space_is_defensive_copy_of_valid_adapter_payload() -> None:
    snapshot = fresh_snapshot()
    repo = MemoryFixture({(ALICE, A): snapshot})
    result = GetSpace(repo).execute(Principal(ALICE), A)
    assert result == snapshot.space
    assert result is not snapshot.space
    assert result.id is not snapshot.space.id
    assert result.id.value is not snapshot.space.id.value
    assert result.budget is not snapshot.space.budget
    # Mutating adapter-owned objects cannot modify already-authorized result.
    object.__setattr__(snapshot.space.id.value, "int", B.value.int)
    object.__setattr__(snapshot.space.budget, "limit_minor", -1)
    assert result.id == A
    assert result.budget.limit_minor == 25


def test_repository_argument_mutation_cannot_change_expected_scope() -> None:
    class MutatingRepo:
        def find_access_snapshot(
            self, principal_id: PrincipalId, space_id: SpaceId
        ) -> SpaceAccessSnapshot:
            object.__setattr__(principal_id.value, "int", BOB.value.int)
            object.__setattr__(space_id.value, "int", B.value.int)
            return SpaceAccessSnapshot(SPACE_B, membership(BOB, B))

    principal = Principal(ALICE)
    target = SpaceId(A.value)
    with pytest.raises(SpaceUnavailable, match="^Space unavailable$"):
        GetSpace(MutatingRepo()).execute(principal, target)
    assert principal.id == ALICE
    assert target == A


@pytest.mark.parametrize(
    ("target", "enum_type", "attribute", "value"),
    [
        ("budget", Currency, "currency", "EUR"),
        ("budget", Currency, "currency", "BRL"),
        ("budget", Currency, "currency", "USD"),
        ("membership", MembershipRole, "role", "owner"),
        ("membership", MembershipRole, "role", "member"),
        ("membership", MembershipRole, "role", "admin"),
        ("membership", MembershipStatus, "status", "active"),
        ("membership", MembershipStatus, "status", "revoked"),
        ("membership", MembershipStatus, "status", "unknown"),
    ],
)
def test_use_case_fails_closed_with_exact_type_forged_enum_snapshot(
    target: str,
    enum_type: type[Currency] | type[MembershipRole] | type[MembershipStatus],
    attribute: str,
    value: str,
) -> None:
    snapshot = fresh_snapshot()
    fake_member = str.__new__(enum_type, value)
    assert type(fake_member) is enum_type
    record = snapshot.space.budget if target == "budget" else snapshot.membership
    object.__setattr__(record, attribute, fake_member)
    repo = MemoryFixture({(ALICE, A): snapshot})
    with pytest.raises(SpaceUnavailable) as error:
        GetSpace(repo).execute(Principal(ALICE), A)
    assert str(error.value) == "Space unavailable"
    assert error.value.__context__ is None

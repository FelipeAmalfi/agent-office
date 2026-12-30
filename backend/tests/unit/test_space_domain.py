from decimal import Decimal
from typing import cast
from uuid import UUID

import pytest

from app.contexts.identity.domain.principal import Principal
from app.contexts.spaces.domain.budget import MAX_BUDGET_MINOR, BudgetPreference, Currency
from app.contexts.spaces.domain.membership import MembershipRole, MembershipStatus, SpaceMembership
from app.contexts.spaces.domain.space import Space
from app.shared.kernel.identifiers import PrincipalId, SpaceId

ID = "11111111-1111-4111-8111-111111111111"
SPACE = SpaceId.parse(ID)
ACTOR = PrincipalId.parse(ID)


def test_identifiers_are_distinct_and_explicitly_serializable() -> None:
    assert SPACE.as_text() == ACTOR.as_text() == ID
    assert SPACE != ACTOR
    assert ID not in repr(SPACE)
    assert ID not in repr(ACTOR)


@pytest.mark.parametrize(
    "value",
    [
        "",
        "not-a-uuid",
        "11111111111141118111111111111111",
        "{11111111-1111-4111-8111-111111111111}",
        "11111111-1111-4111-8111-11111111111A",
        "11111111-1111-1111-8111-111111111111",  # not v4
        "11111111-1111-4111-0111-111111111111",  # not RFC variant
        " 11111111-1111-4111-8111-111111111111",
        "00000000-0000-0000-0000-000000000000",
        None,
    ],
)
@pytest.mark.parametrize("identifier", [PrincipalId, SpaceId])
def test_invalid_identifiers_are_rejected(
    value: object, identifier: type[PrincipalId] | type[SpaceId]
) -> None:
    with pytest.raises(ValueError, match="Invalid opaque identifier"):
        identifier.parse(cast(str, value))


def test_direct_id_constructor_cannot_bypass_uuid_validation() -> None:
    with pytest.raises(ValueError):
        SpaceId(cast(UUID, ID))
    with pytest.raises(ValueError):
        PrincipalId(UUID(int=0))


def test_identity_membership_and_space_validate_distinct_id_types() -> None:
    with pytest.raises(ValueError):
        Principal(cast(PrincipalId, SPACE))
    with pytest.raises(ValueError):
        SpaceMembership(ACTOR, cast(SpaceId, ACTOR), MembershipStatus.ACTIVE, MembershipRole.MEMBER)
    with pytest.raises(ValueError):
        SpaceMembership(ACTOR, SPACE, cast(MembershipStatus, "active"), MembershipRole.MEMBER)
    with pytest.raises(ValueError):
        SpaceMembership(ACTOR, SPACE, MembershipStatus.ACTIVE, cast(MembershipRole, "admin"))
    with pytest.raises(ValueError):
        Space(cast(SpaceId, ACTOR), "Synthetic", BudgetPreference(Currency.BRL, 1))


@pytest.mark.parametrize("currency", [Currency.BRL, Currency.USD])
@pytest.mark.parametrize("value", [0, 1, 12345, MAX_BUDGET_MINOR])
def test_budget_is_exact_nonnegative_minor_units(currency: Currency, value: int) -> None:
    preference = BudgetPreference(currency, value)
    assert preference.currency is currency
    assert preference.limit_minor == value


@pytest.mark.parametrize(
    "value", [-1, MAX_BUDGET_MINOR + 1, 2**64, 0.01, 1.0, Decimal("1.00"), True, False, "12"]
)
def test_budget_rejects_negative_overflow_fraction_and_noninteger(value: object) -> None:
    with pytest.raises(ValueError, match="Invalid budget limit"):
        BudgetPreference(Currency.BRL, cast(int, value))


@pytest.mark.parametrize("currency", ["BRL", "EUR", None])
def test_budget_requires_explicit_supported_currency(currency: object) -> None:
    with pytest.raises(ValueError, match="Unsupported budget currency"):
        BudgetPreference(cast(Currency, currency), 0)


@pytest.mark.parametrize("name", ["", " ", "x" * 121, "unsafe\nname", "unsafe\u0000name"])
def test_space_name_validation_does_not_echo_input(name: str) -> None:
    with pytest.raises(ValueError, match="Invalid Space display name"):
        Space(SPACE, name, BudgetPreference(Currency.BRL, 0))


def test_private_fields_are_not_in_default_repr() -> None:
    space = Space(SPACE, "Synthetic private name", BudgetPreference(Currency.BRL, 4100))
    membership = SpaceMembership(ACTOR, SPACE, MembershipStatus.ACTIVE, MembershipRole.MEMBER)
    assert ID not in repr(Principal(ACTOR))
    assert ID not in repr(membership)
    assert ID not in repr(space)
    assert space.display_name not in repr(space)
    assert "4100" not in repr(space)


@pytest.mark.parametrize("value", ["EUR", "BRL", "USD"])
def test_budget_rejects_forged_currency_even_if_text_matches(value: str) -> None:
    fake = str.__new__(Currency, value)
    assert type(fake) is Currency
    with pytest.raises(ValueError, match="Unsupported budget currency"):
        BudgetPreference(fake, 10)


@pytest.mark.parametrize("value", ["owner", "member", "admin"])
def test_membership_rejects_forged_roles_even_if_text_matches(value: str) -> None:
    fake = str.__new__(MembershipRole, value)
    assert type(fake) is MembershipRole
    with pytest.raises(ValueError, match="Invalid membership role"):
        SpaceMembership(ACTOR, SPACE, MembershipStatus.ACTIVE, fake)


@pytest.mark.parametrize("value", ["active", "revoked", "unknown"])
def test_membership_rejects_forged_status_even_if_text_matches(value: str) -> None:
    fake = str.__new__(MembershipStatus, value)
    assert type(fake) is MembershipStatus
    with pytest.raises(ValueError, match="Invalid membership status"):
        SpaceMembership(ACTOR, SPACE, fake, MembershipRole.MEMBER)

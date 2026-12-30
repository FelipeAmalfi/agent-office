from dataclasses import dataclass, field
from typing import cast

import pytest

from app.contexts.identity.application.authenticate import (
    Authenticate,
    AuthenticationDenied,
    AuthenticationUnavailable,
)
from app.contexts.identity.application.ports.authentication import InvalidCredential, SubjectBinding
from app.contexts.identity.domain.federated_identity import FederatedSubject
from app.shared.kernel.identifiers import PrincipalId

ISSUER = "https://identity.example.test"
ISSUER_B = "https://another.example.test"
ACTOR = PrincipalId.parse("11111111-1111-4111-8111-111111111111")


class VerifiedFixture:
    """Pure application fixture; not a production verifier."""

    def verify(self, token: str) -> FederatedSubject:
        if token != "synthetic input":
            raise InvalidCredential()
        return FederatedSubject(ISSUER, "synthetic-subject")


@dataclass
class BindingFixture:
    binding: SubjectBinding | None = None
    calls: list[FederatedSubject] = field(default_factory=list)

    def find_binding(self, subject: FederatedSubject) -> SubjectBinding | None:
        self.calls.append(subject)
        return self.binding


def subject() -> FederatedSubject:
    return FederatedSubject(ISSUER, "synthetic-subject")


def binding() -> SubjectBinding:
    return SubjectBinding(subject(), ACTOR, True)


@pytest.mark.parametrize("case", ["missing", "revoked", "wrong-issuer", "wrong-subject"])
def test_mapping_denial_uniform(case: str) -> None:
    item = {
        "missing": None,
        "revoked": SubjectBinding(subject(), ACTOR, False),
        "wrong-issuer": SubjectBinding(FederatedSubject(ISSUER_B, subject().subject), ACTOR, True),
        "wrong-subject": SubjectBinding(FederatedSubject(ISSUER, "other-subject"), ACTOR, True),
    }[case]
    repo = BindingFixture(item)
    with pytest.raises(AuthenticationDenied) as error:
        Authenticate(VerifiedFixture(), repo).execute("synthetic input")
    assert str(error.value) == "Authentication denied"
    assert error.value.__context__ is None
    assert repo.calls == [subject()]


def test_never_reuses_binding_after_revocation() -> None:
    repo = BindingFixture(binding())
    service = Authenticate(VerifiedFixture(), repo)
    assert service.execute("synthetic input").id == ACTOR
    repo.binding = SubjectBinding(subject(), ACTOR, False)
    with pytest.raises(AuthenticationDenied, match="^Authentication denied$"):
        service.execute("synthetic input")
    assert repo.calls == [subject(), subject()]


@pytest.mark.parametrize("token", [ACTOR, None, "wrong input"])
def test_invalid_input_never_reaches_binding(token: object) -> None:
    repo = BindingFixture(binding())
    with pytest.raises(AuthenticationDenied, match="^Authentication denied$"):
        Authenticate(VerifiedFixture(), repo).execute(cast(str, token))
    assert not repo.calls


def test_verifier_and_repository_errors_are_sanitized() -> None:
    class FailedVerifier:
        def verify(self, token: str) -> FederatedSubject:
            raise RuntimeError("synthetic private detail")

    class FailedRepo:
        def find_binding(self, subject: FederatedSubject) -> SubjectBinding:
            raise RuntimeError("synthetic private detail")

    for service in (
        Authenticate(FailedVerifier(), BindingFixture()),
        Authenticate(VerifiedFixture(), FailedRepo()),
    ):
        with pytest.raises(AuthenticationUnavailable) as error:
            service.execute("synthetic input")
        assert str(error.value) == "Authentication unavailable"
        assert error.value.__context__ is None


@pytest.mark.parametrize("field", ["subject", "principal_id", "active"])
def test_missing_binding_slots_deny(field: str) -> None:
    item = binding()
    object.__delattr__(item, field)
    with pytest.raises(AuthenticationDenied, match="^Authentication denied$"):
        Authenticate(VerifiedFixture(), BindingFixture(item)).execute("synthetic input")


def test_malformed_nested_binding_deny_without_comparing_untrusted_value() -> None:
    class EqualityTrap:
        def __eq__(self, other: object) -> bool:
            raise AssertionError("Invalid values must not participate in equality")

    item = binding()
    object.__setattr__(item.subject, "issuer", EqualityTrap())
    with pytest.raises(AuthenticationDenied, match="^Authentication denied$"):
        Authenticate(VerifiedFixture(), BindingFixture(item)).execute("synthetic input")


def test_defensive_principal_copy_independent_of_adapter_binding() -> None:
    item = binding()
    principal = Authenticate(VerifiedFixture(), BindingFixture(item)).execute("synthetic input")
    assert principal.id == ACTOR
    assert principal.id is not item.principal_id
    object.__setattr__(item.principal_id.value, "int", 0)
    assert principal.id == ACTOR


def test_binding_repo_cannot_mutate_expected_subject_pair() -> None:
    class MutatingRepo:
        def find_binding(self, subject: FederatedSubject) -> SubjectBinding:
            object.__setattr__(subject, "issuer", ISSUER_B)
            return SubjectBinding(subject, ACTOR, True)

    with pytest.raises(AuthenticationDenied, match="^Authentication denied$"):
        Authenticate(VerifiedFixture(), MutatingRepo()).execute("synthetic input")

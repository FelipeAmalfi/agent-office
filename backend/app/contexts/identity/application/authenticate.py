"""Resolve an internal Principal only from a verified, actively bound subject."""

from dataclasses import dataclass, field

from app.contexts.identity.application.ports.authentication import (
    InvalidCredential,
    SubjectBinding,
    SubjectBindingRepository,
    TokenVerifier,
)
from app.contexts.identity.domain.federated_identity import FederatedSubject
from app.contexts.identity.domain.principal import Principal


class AuthenticationDenied(Exception):
    """Generic denial for invalid credentials or associations."""

    def __init__(self) -> None:
        super().__init__("Authentication denied")


class AuthenticationUnavailable(Exception):
    """Operational failure without credential or provider details."""

    def __init__(self) -> None:
        super().__init__("Authentication unavailable")


def _verified_copy(subject: FederatedSubject) -> FederatedSubject:
    if type(subject) is not FederatedSubject:
        raise ValueError("Invalid verified identity")
    return FederatedSubject(subject.issuer, subject.subject)


def _bound_principal(subject: FederatedSubject, binding: SubjectBinding | None) -> Principal:
    if type(binding) is not SubjectBinding:
        raise ValueError("Unavailable binding")
    verified = SubjectBinding(binding.subject, binding.principal_id, binding.active)
    if verified.active is not True or verified.subject != subject:
        raise ValueError("Unavailable binding")
    return Principal(verified.principal_id)


@dataclass(frozen=True, slots=True)
class Authenticate:
    verifier: TokenVerifier = field(repr=False)
    repository: SubjectBindingRepository = field(repr=False)

    def execute(self, token: str) -> Principal:
        """No raw actor/principal ID is accepted at this boundary."""
        if type(token) is not str:
            raise AuthenticationDenied()
        try:
            verified = self.verifier.verify(token)
        except InvalidCredential:
            denied = True
            unavailable = False
            verified = None
        except Exception:
            denied = False
            unavailable = True
            verified = None
        else:
            denied = unavailable = False
        if unavailable:
            raise AuthenticationUnavailable() from None
        if denied or verified is None:
            raise AuthenticationDenied() from None
        try:
            subject = _verified_copy(verified)
        except (AttributeError, TypeError, ValueError):
            valid = False
        else:
            valid = True
        if not valid:
            raise AuthenticationDenied() from None

        try:
            # Port receives a distinct verified identifier pair; expected scope stays local.
            binding = self.repository.find_binding(
                FederatedSubject(subject.issuer, subject.subject)
            )
        except Exception:
            unavailable = True
            binding = None
        else:
            unavailable = False
        if unavailable:
            raise AuthenticationUnavailable() from None

        try:
            return _bound_principal(subject, binding)
        except (AttributeError, TypeError, ValueError):
            pass
        raise AuthenticationDenied() from None

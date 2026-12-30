"""Narrow, offline RS256 JWT access-token verification using PyJWT/cryptography."""

import base64
import json
import re
from dataclasses import dataclass, field

import jwt
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey

from app.contexts.identity.application.ports.authentication import InvalidCredential
from app.contexts.identity.domain.federated_identity import (
    FederatedSubject,
    validate_identifier,
    validate_issuer,
)

MAX_TOKEN_LENGTH = 8192
MAX_LIFETIME_SECONDS = 15 * 60
MAX_NUMERIC_DATE = 2**53 - 1  # exact JSON integer bound
_SEGMENT = re.compile(r"[A-Za-z0-9_-]+")
_REQUIRED = ("iss", "aud", "sub", "exp", "nbf", "iat", "jti", "client_id")


def _decode_segment(value: str) -> bytes:
    if not _SEGMENT.fullmatch(value):
        raise ValueError("Invalid compact form")
    raw = base64.b64decode(value + "=" * (-len(value) % 4), altchars=b"-_", validate=True)
    if base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii") != value:
        raise ValueError("Invalid compact form")
    return raw


def _object_pairs(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON member")
        result[key] = value
    return result


def _reject_constant(_: str) -> None:
    raise ValueError("Invalid JSON number")


def _json_object(raw: bytes) -> dict[str, object]:
    parsed = json.loads(
        raw.decode("utf-8"), object_pairs_hook=_object_pairs, parse_constant=_reject_constant
    )
    if type(parsed) is not dict:
        raise ValueError("Invalid JSON object")
    pending: list[tuple[object, int]] = [(parsed, 0)]
    while pending:
        value, depth = pending.pop()
        if depth > 16:
            raise ValueError("Excessive JSON depth")
        if isinstance(value, dict):
            pending.extend((item, depth + 1) for item in value.values())
        elif isinstance(value, list):
            pending.extend((item, depth + 1) for item in value)
    return parsed


def _strict_date(claims: dict[str, object], name: str) -> int:
    value = claims.get(name)
    if type(value) is not int or not 0 <= value <= MAX_NUMERIC_DATE:
        raise ValueError("Invalid NumericDate")
    return value


def _strict_text(claims: dict[str, object], name: str, *, limit: int = 255) -> str:
    value = claims.get(name)
    if type(value) is not str:
        raise ValueError("Invalid claim")
    validate_identifier(value, max_length=limit)
    return value


@dataclass(frozen=True, slots=True)
class RS256AccessTokenVerifier:
    """One explicitly trusted issuer/audience/client/key; no JOSE header-driven lookup.

    The public key must originate from a trusted future configuration boundary.
    This adapter has no private key, network fetch, token issuer or login flow.
    """

    issuer: str = field(repr=False)
    audience: str = field(repr=False)
    client_id: str = field(repr=False)
    key_id: str = field(repr=False)
    public_key: RSAPublicKey = field(repr=False)

    def __post_init__(self) -> None:
        validate_issuer(self.issuer)
        validate_identifier(self.audience, max_length=512)
        validate_identifier(self.client_id)
        validate_identifier(self.key_id)
        if not isinstance(self.public_key, RSAPublicKey):
            raise ValueError("Trusted RSA public key required")
        if not 2048 <= self.public_key.key_size <= 4096:
            raise ValueError("Unsupported RSA public key size")
        if self.public_key.public_numbers().e != 65537:
            raise ValueError("Unsupported RSA public exponent")

    def verify(self, token: str) -> FederatedSubject:
        """Verify compact JWT signature, strict profile and trusted claims; no echo."""
        try:
            return self._verify(token)
        except (jwt.InvalidTokenError, ValueError, TypeError, OverflowError, RecursionError):
            pass
        # Raise outside exception handling to discard errors that may include raw data.
        raise InvalidCredential() from None

    def _verify(self, token: str) -> FederatedSubject:
        if type(token) is not str or not 1 <= len(token) <= MAX_TOKEN_LENGTH:
            raise ValueError("Invalid compact token")
        segments = token.split(".")
        if len(segments) != 3:
            raise ValueError("Invalid compact token")
        header_raw, payload_raw, signature = (_decode_segment(s) for s in segments)
        if len(header_raw) > 1024 or len(signature) != (self.public_key.key_size + 7) // 8:
            raise ValueError("Invalid compact token")
        header = _json_object(header_raw)
        # Exact protected header set; no JWK, jku/x5u, embedded keys, crit, b64 overrides,
        # symmetric algorithms, token-driven algorithm/key selection, or ID tokens.
        if header != {"alg": "RS256", "typ": "at+jwt", "kid": self.key_id}:
            raise ValueError("Unexpected token header")

        # Reject ambiguous or excessively nested JSON before sending it to the library.
        # These claims are not trusted or used for identity until verification succeeds.
        claims = _json_object(payload_raw)

        # Verify cryptographic signature, issuer, audience and time claims through
        # the maintained JOSE library, never through our own crypto.
        jwt.decode(
            token,
            self.public_key,
            algorithms=["RS256"],
            issuer=self.issuer,
            audience=self.audience,
            leeway=0,
            options={
                "require": list(_REQUIRED),
                "verify_signature": True,
                "verify_exp": True,
                "verify_nbf": True,
                "verify_iat": True,
                "verify_iss": True,
                "verify_aud": True,
                "verify_sub": True,
                "verify_jti": True,
                "strict_aud": True,
            },
        )

        # Independently reject duplicate JSON claims and permissive NumericDate
        # coercions after signature verification of the exact compact payload.
        issuer = _strict_text(claims, "iss", limit=512)
        audience = _strict_text(claims, "aud", limit=512)
        client_id = _strict_text(claims, "client_id")
        subject = _strict_text(claims, "sub")
        _strict_text(claims, "jti")
        if issuer != self.issuer or audience != self.audience or client_id != self.client_id:
            raise ValueError("Unexpected token scope")
        issued = _strict_date(claims, "iat")
        not_before = _strict_date(claims, "nbf")
        expires = _strict_date(claims, "exp")
        if not issued <= not_before < expires or expires - issued > MAX_LIFETIME_SECONDS:
            raise ValueError("Invalid token lifetime")
        # Only the verified (issuer, subject) crosses into application. Other
        # claims (including any actor ID, roles or Space IDs) never confer access.
        return FederatedSubject(issuer, subject)

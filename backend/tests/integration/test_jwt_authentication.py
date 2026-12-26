"""Real signature validation with ephemeral synthetic keys; no real identity or token fixtures."""

import base64
import json
from dataclasses import dataclass, field
from time import time
from typing import cast

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from app.contexts.identity.adapters.jwt_verifier import MAX_TOKEN_LENGTH, RS256AccessTokenVerifier
from app.contexts.identity.application.authenticate import Authenticate, AuthenticationDenied
from app.contexts.identity.application.ports.authentication import InvalidCredential, SubjectBinding
from app.contexts.identity.domain.federated_identity import FederatedSubject
from app.shared.kernel.identifiers import PrincipalId

ISSUER = "https://identity.example.test/tenant"
ISSUER_B = "https://other.example.test/tenant"
AUDIENCE = "agent-office-api"
CLIENT = "synthetic-client"
KEY_ID = "synthetic-key"
SUBJECT = "sample-subject"
ACTOR = PrincipalId.parse("11111111-1111-4111-8111-111111111111")
OTHER_ACTOR = PrincipalId.parse("22222222-2222-4222-8222-222222222222")


@pytest.fixture(scope="module")
def key() -> rsa.RSAPrivateKey:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture(scope="module")
def other_key() -> rsa.RSAPrivateKey:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def verifier(key: rsa.RSAPrivateKey) -> RS256AccessTokenVerifier:
    return RS256AccessTokenVerifier(ISSUER, AUDIENCE, CLIENT, KEY_ID, key.public_key())


def claims(**overrides: object) -> dict[str, object]:
    now = int(time())
    return {
        "iss": ISSUER,
        "aud": AUDIENCE,
        "client_id": CLIENT,
        "sub": SUBJECT,
        "jti": "synthetic-token-identifier",
        "iat": now - 10,
        "nbf": now - 5,
        "exp": now + 120,
        **overrides,
    }


def signed(key: rsa.RSAPrivateKey, payload: dict[str, object], **headers: object) -> str:
    return jwt.api_jws.encode(
        json.dumps(payload).encode(),
        key,
        algorithm="RS256",
        headers={"typ": "at+jwt", "kid": KEY_ID, **headers},
    )


def assert_invalid(verifier: RS256AccessTokenVerifier, token: str) -> None:
    with pytest.raises(InvalidCredential) as error:
        verifier.verify(token)
    assert str(error.value) == "Invalid credential"
    assert error.value.__context__ is None


def test_real_signature_and_trusted_scope(
    verifier: RS256AccessTokenVerifier, key: rsa.RSAPrivateKey
) -> None:
    subject = verifier.verify(signed(key, claims(actor_id=OTHER_ACTOR.as_text(), role="admin")))
    assert subject == FederatedSubject(ISSUER, SUBJECT)
    assert SUBJECT not in repr(subject)
    assert ISSUER not in repr(subject)


def test_wrong_key(verifier: RS256AccessTokenVerifier, other_key: rsa.RSAPrivateKey) -> None:
    assert_invalid(verifier, signed(other_key, claims()))


def test_signature_tamper(verifier: RS256AccessTokenVerifier, key: rsa.RSAPrivateKey) -> None:
    token = signed(key, claims())
    header, _, signature = token.split(".")
    replacement = (
        base64.urlsafe_b64encode(json.dumps(claims(sub="tampered")).encode())
        .rstrip(b"=")
        .decode("ascii")
    )
    assert_invalid(verifier, f"{header}.{replacement}.{signature}")


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("iss", ISSUER_B),
        ("iss", ISSUER + "/"),
        ("iss", None),
        ("aud", "different-service"),
        ("aud", [AUDIENCE]),
        ("aud", [AUDIENCE, "another-service"]),
        ("client_id", "other-client"),
        ("sub", ""),
        ("sub", " "),
        ("sub", "with whitespace"),
        ("sub", "subject\u0000"),
        ("sub", "x" * 256),
        ("sub", 26),
        ("sub", None),
        ("jti", ""),
        ("jti", 26),
        ("jti", None),
        ("exp", True),
        ("nbf", 1.5),
        ("iat", "1"),
        ("iat", False),
        ("exp", 2**55),
        ("iat", -1),
    ],
)
def test_invalid_scope_or_non_strict_claim(
    verifier: RS256AccessTokenVerifier, key: rsa.RSAPrivateKey, name: str, value: object
) -> None:
    assert_invalid(verifier, signed(key, claims(**{name: value})))


@pytest.mark.parametrize("missing", ["iss", "aud", "client_id", "sub", "jti", "iat", "nbf", "exp"])
def test_missing_claim(
    verifier: RS256AccessTokenVerifier, key: rsa.RSAPrivateKey, missing: str
) -> None:
    payload = claims()
    del payload[missing]
    assert_invalid(verifier, signed(key, payload))


@pytest.mark.parametrize(
    "case", ["expired", "future-nbf", "future-iat", "long-lived", "nbf-late", "nbf-before-iat"]
)
def test_invalid_time(
    verifier: RS256AccessTokenVerifier, key: rsa.RSAPrivateKey, case: str
) -> None:
    now = int(time())
    overrides = {
        "expired": {"exp": now - 1},
        "future-nbf": {"nbf": now + 60},
        "future-iat": {"iat": now + 60},
        "long-lived": {"exp": now + 3600},
        "nbf-late": {"nbf": now + 120},
        "nbf-before-iat": {"nbf": now - 20},
    }[case]
    assert_invalid(verifier, signed(key, claims(**overrides)))


@pytest.mark.parametrize(
    "headers",
    [
        {"typ": "JWT"},
        {"typ": "id+jwt"},
        {"kid": "unrecognized"},
        {"jku": "https://untrusted.example.test/keys"},
        {"x5u": "https://untrusted.example.test/cert"},
        {"jwk": {}},
        {"crit": ["b64"]},
        {"b64": False},
        {"unexpected": "header"},
    ],
)
def test_header_allowlist_rejects_signed_tokens(
    verifier: RS256AccessTokenVerifier, key: rsa.RSAPrivateKey, headers: dict[str, object]
) -> None:
    assert_invalid(verifier, signed(key, claims(), **headers))


def test_none_hs_and_rs384_algorithms_denied(
    verifier: RS256AccessTokenVerifier, key: rsa.RSAPrivateKey
) -> None:
    header = {"typ": "at+jwt", "kid": KEY_ID}
    unsigned = jwt.encode(claims(), "", algorithm="none", headers=header)
    # Ephemeral symmetric test value, not a credential or a configured verifier secret.
    import secrets

    symmetric = jwt.encode(claims(), secrets.token_bytes(32), algorithm="HS256", headers=header)
    other_algorithm = jwt.encode(claims(), key, algorithm="RS384", headers=header)
    for token in (unsigned, symmetric, other_algorithm):
        assert_invalid(verifier, token)


def test_key_confusion_configuration_rejects_private_and_raw_keys(key: rsa.RSAPrivateKey) -> None:
    public_der = key.public_key().public_bytes(
        serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    for invalid in (public_der, b"", key):
        with pytest.raises(ValueError, match="Trusted RSA public key required"):
            RS256AccessTokenVerifier(
                ISSUER, AUDIENCE, CLIENT, KEY_ID, cast(rsa.RSAPublicKey, invalid)
            )


def test_small_rsa_key_rejected() -> None:
    small = rsa.generate_private_key(public_exponent=65537, key_size=1024)
    with pytest.raises(ValueError, match="Unsupported RSA public key size"):
        RS256AccessTokenVerifier(ISSUER, AUDIENCE, CLIENT, KEY_ID, small.public_key())


@pytest.mark.parametrize(
    "issuer",
    [
        "http://example.test",
        "https://example.test?",
        "https://example.test#",
        "https://user@example.test",
    ],
)
def test_untrusted_config_invalid_issuer(key: rsa.RSAPrivateKey, issuer: str) -> None:
    with pytest.raises(ValueError, match="Invalid issuer identifier"):
        RS256AccessTokenVerifier(issuer, AUDIENCE, CLIENT, KEY_ID, key.public_key())


@pytest.mark.parametrize(
    "token", ["", "not-a-token", "a.b.c.d", "a..c", "é.b.c", "a=.b.c", "a" * (MAX_TOKEN_LENGTH + 1)]
)
def test_malformed_compact_token(verifier: RS256AccessTokenVerifier, token: str) -> None:
    assert_invalid(verifier, token)


def test_duplicate_signed_claims_rejected(
    verifier: RS256AccessTokenVerifier, key: rsa.RSAPrivateKey
) -> None:
    # Sign exact malformed payload with the maintained library's JWS layer.
    raw = json.dumps(claims()).encode()[:-1] + b', "sub": "duplicate"}'
    token = jwt.api_jws.encode(
        raw, key, algorithm="RS256", headers={"typ": "at+jwt", "kid": KEY_ID}
    )
    assert_invalid(verifier, token)


def test_malformed_signed_json_rejected(
    verifier: RS256AccessTokenVerifier, key: rsa.RSAPrivateKey
) -> None:
    token = jwt.api_jws.encode(
        b'{"sub": NaN}', key, algorithm="RS256", headers={"typ": "at+jwt", "kid": KEY_ID}
    )
    assert_invalid(verifier, token)


def test_deeply_nested_signed_json_fails_closed(
    verifier: RS256AccessTokenVerifier, key: rsa.RSAPrivateKey
) -> None:
    raw = (
        json.dumps(claims()).encode()[:-1]
        + b', "extra": '
        + b"[" * 1100
        + b"0"
        + b"]" * 1100
        + b"}"
    )
    token = jwt.api_jws.encode(
        raw, key, algorithm="RS256", headers={"typ": "at+jwt", "kid": KEY_ID}
    )
    assert_invalid(verifier, token)


@dataclass
class BindingsFixture:
    records: dict[FederatedSubject, SubjectBinding] = field(default_factory=dict)
    requests: list[FederatedSubject] = field(default_factory=list)

    def find_binding(self, subject: FederatedSubject) -> SubjectBinding | None:
        self.requests.append(subject)
        return self.records.get(subject)


def test_authenticate_maps_verified_pair_never_actor_claim(
    verifier: RS256AccessTokenVerifier, key: rsa.RSAPrivateKey
) -> None:
    subject = FederatedSubject(ISSUER, SUBJECT)
    fixture = BindingsFixture({subject: SubjectBinding(subject, ACTOR, True)})
    principal = Authenticate(verifier, fixture).execute(
        signed(key, claims(actor_id=OTHER_ACTOR.as_text(), principal_id=OTHER_ACTOR.as_text()))
    )
    assert principal.id == ACTOR
    assert fixture.requests == [subject]


def test_verified_other_issuer_has_no_subject_only_mapping(key: rsa.RSAPrivateKey) -> None:
    subject = FederatedSubject(ISSUER, SUBJECT)
    fixture = BindingsFixture({subject: SubjectBinding(subject, ACTOR, True)})
    other = RS256AccessTokenVerifier(ISSUER_B, AUDIENCE, CLIENT, KEY_ID, key.public_key())
    with pytest.raises(AuthenticationDenied, match="^Authentication denied$"):
        Authenticate(other, fixture).execute(signed(key, claims(iss=ISSUER_B)))
    assert fixture.requests == [FederatedSubject(ISSUER_B, SUBJECT)]


def test_invalid_signature_does_not_reach_mapping(
    verifier: RS256AccessTokenVerifier, other_key: rsa.RSAPrivateKey
) -> None:
    fixture = BindingsFixture()
    with pytest.raises(AuthenticationDenied, match="^Authentication denied$"):
        Authenticate(verifier, fixture).execute(signed(other_key, claims()))
    assert not fixture.requests

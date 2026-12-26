"""R1A isolated signed actor provenance proof; never imported by production.

The three pins represent local synthetic trust roots. This is not a service
authentication API, grant, authorization cache, or durable replay mechanism.
"""

import base64
import hashlib
import json
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from threading import Lock
from typing import Protocol
from uuid import UUID

import jwt
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPrivateKey, RSAPublicKey

_MAX_DATE = 2**53 - 1
_MAX_COMPACT = 8192
_MAX_TTL = 60
_MAX_SOURCE_TTL = 300
_SEGMENT = re.compile(r"[A-Za-z0-9_-]+")
_SOURCE_FIELDS = frozenset({"iss", "aud", "sub", "jti", "iat", "nbf", "exp"})
_ASSERTION_FIELDS = frozenset(
    {
        "iss",
        "aud",
        "principal",
        "workload",
        "workload_jti",
        "workload_iat",
        "workload_exp",
        "source_iat",
        "source_exp",
        "v",
        "op",
        "space",
        "intent",
        "nonce",
        "iat",
        "nbf",
        "exp",
    }
)


class DelegationDenied(Exception):
    """Generic proof denial, not a grant decision or transport error."""

    def __init__(self) -> None:
        super().__init__("Delegation denied")


@dataclass(frozen=True, slots=True)
class Profile:
    issuer: str
    audience: str
    typ: str
    kid: str


ACCESS = Profile("r1a-access-source", "r1a-identity", "r1a-access+jwt", "r1a-access")
WORKLOAD = Profile("r1a-workload-source", "r1a-private", "r1a-workload+jwt", "r1a-workload")
ASSERTION = Profile("r1a-identity", "r1a-authority", "r1a-delegation+jwt", "r1a-assertion")


def _opaque(value: object) -> str:
    if type(value) is not str:
        raise ValueError("Invalid identifier")
    parsed = UUID(value)
    if parsed.version != 4 or str(parsed) != value:
        raise ValueError("Invalid identifier")
    return value


def _date(value: object) -> int:
    if type(value) is not int or not 0 <= value <= _MAX_DATE:
        raise ValueError("Invalid date")
    return value


@dataclass(frozen=True, slots=True)
class RequestContext:
    """Invocation expectation supplied independently of a proof; no actor."""

    version: int
    operation: str
    space: str = field(repr=False)
    run: str | None = field(repr=False)
    nonce: str = field(repr=False)

    def __post_init__(self) -> None:
        try:
            if type(self.version) is not int or self.version != 1:
                raise ValueError()
            if type(self.operation) is not str or self.operation not in ("space.read", "run.read"):
                raise ValueError()
            _opaque(self.space)
            _opaque(self.nonce)
            if self.operation == "run.read":
                _opaque(self.run)
            elif self.run is not None:
                raise ValueError()
        except (ValueError, TypeError, AttributeError):
            pass
        else:
            return
        raise ValueError("Invalid request") from None

    def fields(self) -> dict[str, object]:
        result: dict[str, object] = {"v": self.version, "op": self.operation, "space": self.space}
        if self.run is not None:
            result["run"] = self.run
        return result

    def intent(self) -> str:
        canonical = json.dumps(self.fields(), sort_keys=True, separators=(",", ":")).encode("ascii")
        return hashlib.sha256(canonical).hexdigest()


def _copy_context(value: RequestContext) -> RequestContext:
    if type(value) is not RequestContext:
        raise ValueError("Invalid request")
    return RequestContext(value.version, value.operation, value.space, value.run, value.nonce)


@dataclass(frozen=True, slots=True)
class AccessBinding:
    subject: str = field(repr=False)
    principal: str = field(repr=False)
    active: bool


class BindingSource(Protocol):
    def lookup(self, subject: str) -> AccessBinding | None: ...


@dataclass(frozen=True, slots=True)
class DelegationReceipt:
    """Only a verified synthetic assertion, never an authorization decision."""

    principal: str = field(repr=False)
    workload: str = field(repr=False)
    context: RequestContext = field(repr=False)
    intent: str = field(repr=False)
    source_expires_at: int
    workload_expires_at: int
    expires_at: int


def _decode_segment(value: str) -> bytes:
    if not _SEGMENT.fullmatch(value):
        raise ValueError("Invalid encoding")
    raw = base64.b64decode(value + "=" * (-len(value) % 4), altchars=b"-_", validate=True)
    if base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii") != value:
        raise ValueError("Invalid encoding")
    return raw


def _unique_pairs(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for name, value in pairs:
        if name in result:
            raise ValueError("Duplicate member")
        result[name] = value
    return result


def _invalid_number(_: str) -> None:
    raise ValueError("Invalid JSON number")


def _json_object(raw: bytes) -> dict[str, object]:
    parsed = json.loads(
        raw.decode("utf-8"), object_pairs_hook=_unique_pairs, parse_constant=_invalid_number
    )
    if type(parsed) is not dict:
        raise ValueError("Invalid object")
    pending: list[tuple[object, int]] = [(parsed, 0)]
    while pending:
        value, depth = pending.pop()
        if depth > 8:
            raise ValueError("Invalid depth")
        if isinstance(value, dict):
            pending.extend((item, depth + 1) for item in value.values())
        elif isinstance(value, list):
            pending.extend((item, depth + 1) for item in value)
    return parsed


def _check_key(key: RSAPublicKey) -> None:
    if not isinstance(key, RSAPublicKey) or not 2048 <= key.key_size <= 4096:
        raise ValueError("Invalid key")
    if key.public_numbers().e != 65537:
        raise ValueError("Invalid key")


def _separate_keys(*keys: RSAPublicKey) -> None:
    for key in keys:
        _check_key(key)
    moduli = {key.public_numbers().n for key in keys}
    if len(moduli) != len(keys):
        raise ValueError("Trust roots must differ")


def _signed_claims(token: str, key: RSAPublicKey, profile: Profile) -> dict[str, object]:
    if type(token) is not str or not 1 <= len(token) <= _MAX_COMPACT:
        raise ValueError("Invalid compact assertion")
    segments = token.split(".")
    if len(segments) != 3:
        raise ValueError("Invalid compact assertion")
    header_raw, payload_raw, signature = (_decode_segment(segment) for segment in segments)
    if len(header_raw) > 1024 or len(signature) != (key.key_size + 7) // 8:
        raise ValueError("Invalid compact assertion")
    if _json_object(header_raw) != {"alg": "RS256", "typ": profile.typ, "kid": profile.kid}:
        raise ValueError("Invalid protected header")
    # Parse exact bytes only to reject ambiguous syntax before signature verification.
    # No unverified field is consumed as identity or configuration.
    strict = _json_object(payload_raw)
    jwt.decode(
        token,
        key,
        algorithms=["RS256"],
        issuer=profile.issuer,
        audience=profile.audience,
        options={
            "require": ["iss", "aud", "iat", "nbf", "exp"],
            "verify_signature": True,
            "verify_iss": True,
            "verify_aud": True,
            "strict_aud": True,
            # Time uses the injected trusted fixture clock with exact integer semantics.
            "verify_iat": False,
            "verify_nbf": False,
            "verify_exp": False,
        },
    )
    if strict.get("iss") != profile.issuer or strict.get("aud") != profile.audience:
        raise ValueError("Invalid audience")
    return strict


def _times(claims: dict[str, object], now: int, maximum: int) -> tuple[int, int]:
    issued = _date(claims["iat"])
    not_before = _date(claims["nbf"])
    expiry = _date(claims["exp"])
    if not issued == not_before <= now < expiry or expiry - issued > maximum:
        raise ValueError("Invalid time window")
    return issued, expiry


@dataclass(frozen=True, slots=True)
class _VerifiedSource:
    subject: str = field(repr=False)
    jti: str = field(repr=False)
    issued: int
    expires: int


def _source(token: str, key: RSAPublicKey, profile: Profile, now: int) -> _VerifiedSource:
    claims = _signed_claims(token, key, profile)
    if set(claims) != _SOURCE_FIELDS:
        raise ValueError("Invalid source claims")
    issued, expires = _times(claims, now, _MAX_SOURCE_TTL)
    subject = claims["sub"]
    allowed = ("actor-a", "actor-b") if profile is ACCESS else ("gateway-a", "gateway-b")
    if type(subject) is not str or subject not in allowed:
        raise ValueError("Invalid source identity")
    return _VerifiedSource(subject, _opaque(claims["jti"]), issued, expires)


def _principal(binding: AccessBinding | None, subject: str) -> str:
    if type(binding) is not AccessBinding:
        raise ValueError("Invalid binding")
    if type(binding.subject) is not str or binding.subject != subject or binding.active is not True:
        raise ValueError("Invalid binding")
    return _opaque(binding.principal)


@dataclass(frozen=True, slots=True)
class DelegationIssuer:
    """Identity-side only: no raw principal or source-expiry argument."""

    access_key: RSAPublicKey = field(repr=False)
    workload_key: RSAPublicKey = field(repr=False)
    assertion_key: RSAPrivateKey = field(repr=False)
    bindings: BindingSource = field(repr=False)
    clock: Callable[[], int] = field(repr=False)

    def __post_init__(self) -> None:
        if not isinstance(self.assertion_key, RSAPrivateKey):
            raise ValueError("Invalid signer")
        _separate_keys(self.access_key, self.workload_key, self.assertion_key.public_key())

    def issue(self, access: str, workload: str, expectation: RequestContext) -> str:
        try:
            context = _copy_context(expectation)
            now = _date(self.clock())
            actor = _source(access, self.access_key, ACCESS, now)
            caller = _source(workload, self.workload_key, WORKLOAD, now)
            principal = _principal(self.bindings.lookup(actor.subject), actor.subject)
            expiry = min(now + _MAX_TTL, actor.expires, caller.expires)
            payload = context.fields() | {
                "iss": ASSERTION.issuer,
                "aud": ASSERTION.audience,
                "principal": principal,
                "workload": caller.subject,
                "workload_jti": caller.jti,
                "workload_iat": caller.issued,
                "workload_exp": caller.expires,
                "source_iat": actor.issued,
                "source_exp": actor.expires,
                "intent": context.intent(),
                "nonce": context.nonce,
                "iat": now,
                "nbf": now,
                "exp": expiry,
            }
            return jwt.encode(
                payload,
                self.assertion_key,
                algorithm="RS256",
                headers={"typ": ASSERTION.typ, "kid": ASSERTION.kid},
            )
        except Exception:
            pass
        raise DelegationDenied() from None


class ReplayWindow:
    """A single in-process lock; no distributed or durable replay claim."""

    def __init__(self, capacity: int = 256) -> None:
        if type(capacity) is not int or not 1 <= capacity <= 256:
            raise ValueError("Invalid replay capacity")
        self._capacity = capacity
        self._seen: dict[str, int] = {}
        self._latest = 0
        self._lock = Lock()

    def observe(self, now: int) -> None:
        """Track trusted time even when the subsequent credential is denied."""
        observed = _date(now)
        with self._lock:
            if observed < self._latest:
                raise ValueError("Replay rejected")
            self._latest = observed

    def consume(self, nonce: str, retain_until: int, now: int) -> None:
        canonical = _opaque(nonce)
        deadline = _date(retain_until)
        observed = _date(now)
        with self._lock:
            if observed != self._latest or not observed < deadline <= observed + _MAX_SOURCE_TTL:
                raise ValueError("Replay rejected")
            # Require the latest observation, including observations from
            # rejected or concurrent requests; never use a stale clock sample.
            self._seen = {item: expiry for item, expiry in self._seen.items() if expiry > observed}
            if canonical in self._seen or len(self._seen) >= self._capacity:
                raise ValueError("Replay rejected")
            self._seen[canonical] = deadline


def _verified_receipt(
    claims: dict[str, object], caller: _VerifiedSource, context: RequestContext, now: int
) -> DelegationReceipt:
    required = _ASSERTION_FIELDS | ({"run"} if context.run is not None else set())
    if set(claims) != required:
        raise ValueError("Invalid assertion claims")
    issued, expires = _times(claims, now, _MAX_TTL)
    source_iat = _date(claims["source_iat"])
    source_exp = _date(claims["source_exp"])
    workload_iat = _date(claims["workload_iat"])
    workload_exp = _date(claims["workload_exp"])
    if (
        type(claims["v"]) is not int
        or claims["workload"] != caller.subject
        or _opaque(claims["workload_jti"]) != caller.jti
        or workload_iat != caller.issued
        or workload_exp != caller.expires
        or not workload_iat <= issued
        or not source_iat <= issued <= now < source_exp <= source_iat + _MAX_SOURCE_TTL
        or expires != min(issued + _MAX_TTL, source_exp, workload_exp)
    ):
        raise ValueError("Invalid proof provenance")
    expected = context.fields() | {"intent": context.intent(), "nonce": context.nonce}
    for name, value in expected.items():
        if type(claims[name]) is not type(value) or claims[name] != value:
            raise ValueError("Invalid assertion context")
    return DelegationReceipt(
        _opaque(claims["principal"]),
        caller.subject,
        context,
        context.intent(),
        source_exp,
        workload_exp,
        expires,
    )


@dataclass(frozen=True, slots=True)
class DelegationVerifier:
    """Authority-side fixture: independent public key and workload verification."""

    workload_key: RSAPublicKey = field(repr=False)
    assertion_key: RSAPublicKey = field(repr=False)
    clock: Callable[[], int] = field(repr=False)
    replay: ReplayWindow = field(repr=False)

    def __post_init__(self) -> None:
        _separate_keys(self.workload_key, self.assertion_key)

    def _observe(self) -> int:
        now = _date(self.clock())
        observation: object = self.replay.observe(now)
        if observation is not None:
            raise ValueError("Replay unavailable")
        return now

    def verify(self, proof: str, workload: str, expectation: RequestContext) -> DelegationReceipt:
        try:
            now = self._observe()
            context = _copy_context(expectation)
            caller = _source(workload, self.workload_key, WORKLOAD, now)
            claims = _signed_claims(proof, self.assertion_key, ASSERTION)
            receipt = _verified_receipt(claims, caller, context, now)
            # Re-read trustworthy time after verification; crypto/validation may
            # have crossed the deadline. Observe atomically; consume rejects if
            # any concurrent observation has since replaced this sample.
            final_now = self._observe()
            if final_now < now or final_now >= receipt.expires_at:
                raise ValueError("Expired proof")
            # Retain until both signed source credentials expire, not merely
            # until the short assertion expires: reissuing the same still-live
            # sources must not resurrect a consumed request nonce.
            acknowledgement: object = self.replay.consume(
                context.nonce,
                max(receipt.source_expires_at, receipt.workload_expires_at),
                final_now,
            )
            if acknowledgement is not None:
                raise ValueError("Replay unavailable")
            return receipt
        except Exception:
            pass
        raise DelegationDenied() from None

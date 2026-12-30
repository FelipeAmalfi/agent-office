"""R1A private proof: signed provenance without production routes or authority."""

import base64
import json
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, replace
from threading import Barrier
from typing import cast
from uuid import uuid4

import jwt
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from tests.integration.actor_provenance_lab import (
    ACCESS,
    ASSERTION,
    WORKLOAD,
    AccessBinding,
    DelegationDenied,
    DelegationIssuer,
    DelegationReceipt,
    DelegationVerifier,
    Profile,
    ReplayWindow,
    RequestContext,
)

NOW = 1_800_000_000
ACTOR_A = "11111111-1111-4111-8111-111111111111"
ACTOR_B = "22222222-2222-4222-8222-222222222222"
SPACE = "33333333-3333-4333-8333-333333333333"
RUN = "44444444-4444-4444-8444-444444444444"
OTHER = "55555555-5555-4555-8555-555555555555"
NONCE = "66666666-6666-4666-8666-666666666666"


@dataclass
class Clock:
    now: int = NOW

    def __call__(self) -> int:
        return self.now


@dataclass
class Bindings:
    item: AccessBinding | None = AccessBinding("actor-a", ACTOR_A, True)

    def lookup(self, subject: str) -> AccessBinding | None:
        return self.item


def signed(
    key: rsa.RSAPrivateKey, profile: Profile, payload: dict[str, object], **headers: object
) -> str:
    return jwt.api_jws.encode(
        json.dumps(payload).encode("ascii"),
        key,
        algorithm="RS256",
        headers={"typ": profile.typ, "kid": profile.kid, **headers},
    )


def source_claims(profile: Profile, **changes: object) -> dict[str, object]:
    claims: dict[str, object] = {
        "iss": profile.issuer,
        "aud": profile.audience,
        "sub": "actor-a" if profile == ACCESS else "gateway-a",
        "jti": OTHER,
        "iat": NOW - 2,
        "nbf": NOW - 2,
        "exp": NOW + 40,
    }
    return claims | changes


@pytest.fixture(scope="module")
def keys() -> tuple[rsa.RSAPrivateKey, ...]:
    return tuple(rsa.generate_private_key(public_exponent=65537, key_size=2048) for _ in range(4))


@dataclass
class Harness:
    keys: tuple[rsa.RSAPrivateKey, ...]
    clock: Clock
    bindings: Bindings
    issuer: DelegationIssuer
    recipient: DelegationVerifier
    context: RequestContext

    def access(self, **changes: object) -> str:
        return signed(self.keys[0], ACCESS, source_claims(ACCESS, **changes))

    def workload(self, **changes: object) -> str:
        return signed(self.keys[1], WORKLOAD, source_claims(WORKLOAD, **changes))

    def issue(self) -> str:
        return self.issuer.issue(self.access(), self.workload(), self.context)

    def verify(self, proof: str, ctx: RequestContext | None = None) -> DelegationReceipt:
        return self.recipient.verify(proof, self.workload(), ctx or self.context)


@pytest.fixture
def lab(keys: tuple[rsa.RSAPrivateKey, ...]) -> Harness:
    clock = Clock()
    bindings = Bindings()
    return Harness(
        keys,
        clock,
        bindings,
        DelegationIssuer(keys[0].public_key(), keys[1].public_key(), keys[2], bindings, clock),
        DelegationVerifier(keys[1].public_key(), keys[2].public_key(), clock, ReplayWindow(256)),
        RequestContext(1, "space.read", SPACE, None, NONCE),
    )


def denied(action: Callable[[], object]) -> None:
    with pytest.raises(DelegationDenied) as err:
        action()
    assert str(err.value) == "Delegation denied"
    assert err.value.__context__ is None


def test_p1_signed_actor_workload_and_independent_recipient(lab: Harness) -> None:
    proof = lab.issue()
    result = lab.verify(proof)
    assert result.principal == ACTOR_A
    assert result.workload == "gateway-a"
    assert result.context == lab.context
    assert result.source_expires_at == NOW + 40
    assert result.expires_at == NOW + 40
    assert ACTOR_A not in repr(result)
    assert proof not in repr(result)


def test_p1_actor_b_only_from_active_verified_binding(lab: Harness) -> None:
    lab.bindings.item = AccessBinding("actor-b", ACTOR_B, True)
    proof = lab.issuer.issue(lab.access(sub="actor-b"), lab.workload(), lab.context)
    assert lab.verify(proof).principal == ACTOR_B


@pytest.mark.parametrize("operation,run", [("space.read", None), ("run.read", RUN)])
def test_p2_two_read_operations(lab: Harness, operation: str, run: str | None) -> None:
    context = RequestContext(1, operation, SPACE, run, NONCE)
    proof = lab.issuer.issue(lab.access(), lab.workload(), context)
    assert lab.verify(proof, context).context == context


@pytest.mark.parametrize(
    "changes",
    [
        {"version": True},
        {"version": 2},
        {"operation": "run.write"},
        {"space": SPACE.upper().replace("3", "A")},
        {"space": "not-id"},
        {"space": "33333333-3333-1333-8333-333333333333"},
        {"run": RUN},
        {"operation": "run.read"},
        {"nonce": "reuse"},
    ],
)
def test_p2_invalid_request(lab: Harness, changes: dict[str, object]) -> None:
    values = {
        "version": 1,
        "operation": "space.read",
        "space": SPACE,
        "run": None,
        "nonce": NONCE,
    } | changes
    with pytest.raises(ValueError, match="Invalid request"):
        RequestContext(
            cast(int, values["version"]),
            cast(str, values["operation"]),
            cast(str, values["space"]),
            cast(str | None, values["run"]),
            cast(str, values["nonce"]),
        )


@pytest.mark.parametrize(
    "changes",
    [
        {"space": OTHER},
        {"nonce": OTHER},
        {"operation": "run.read", "run": RUN},
    ],
)
def test_p2_independent_context_mismatch_does_not_burn(
    lab: Harness, changes: dict[str, object]
) -> None:
    proof = lab.issue()
    wrong = replace(lab.context, **changes)
    denied(lambda: lab.verify(proof, wrong))
    assert lab.verify(proof).principal == ACTOR_A


@pytest.mark.parametrize(
    "value",
    [
        None,
        AccessBinding("actor-a", ACTOR_A, False),
        AccessBinding("actor-b", ACTOR_A, True),
        AccessBinding("actor-a", "invalid", True),
        AccessBinding("actor-a", ACTOR_A, cast(bool, 1)),
    ],
)
def test_p3_bad_binding(lab: Harness, value: AccessBinding | None) -> None:
    lab.bindings.item = value
    denied(lab.issue)


def test_p3_source_error_never_issues(lab: Harness, monkeypatch: pytest.MonkeyPatch) -> None:
    def unavailable(_: str) -> AccessBinding:
        raise RuntimeError("internal fixture detail")

    monkeypatch.setattr(lab.bindings, "lookup", unavailable)
    denied(lab.issue)


@pytest.mark.parametrize(
    "changes",
    [
        {"actor_id": ACTOR_B},
        {"roles": ["admin"]},
        {"source_exp": NOW + 1000},
        {"sub": ACTOR_A},
        {"iss": "foreign"},
        {"aud": [ACCESS.audience]},
        {"jti": "invalid"},
        {"exp": True},
        {"exp": float(NOW + 40)},
        {"exp": str(NOW + 40)},
        {"iat": NOW + 1},
        {"nbf": NOW - 3},
        {"nbf": NOW + 1},
        {"exp": NOW},
        {"exp": 2**53},
        {"exp": -1},
        {"exp": NOW + 1000},
    ],
)
def test_p3_source_claims_closed_and_timed(lab: Harness, changes: dict[str, object]) -> None:
    denied(lambda: lab.issuer.issue(lab.access(**changes), lab.workload(), lab.context))


@pytest.mark.parametrize(
    "changes",
    [
        {"sub": "unknown"},
        {"sub": ACTOR_A},
        {"active": True},
        {"exp": NOW},
        {"exp": "1800000040"},
        {"jti": "invalid"},
        {"aud": ACCESS.audience},
    ],
)
def test_p3_workload_source_closed(lab: Harness, changes: dict[str, object]) -> None:
    denied(lambda: lab.issuer.issue(lab.access(), lab.workload(**changes), lab.context))


def test_p3_workload_independently_bound(lab: Harness) -> None:
    proof = lab.issue()
    for wrong in (
        lab.workload(sub="gateway-b"),
        lab.workload(jti=RUN),
        lab.workload(exp=NOW + 39),
        lab.access(),
    ):
        denied(lambda wrong=wrong: lab.recipient.verify(proof, wrong, lab.context))
    assert lab.verify(proof).principal == ACTOR_A


def test_p4_wrong_source_keys_and_credential_types(lab: Harness) -> None:
    bad_access = signed(lab.keys[3], ACCESS, source_claims(ACCESS))
    bad_workload = signed(lab.keys[3], WORKLOAD, source_claims(WORKLOAD))
    denied(lambda: lab.issuer.issue(bad_access, lab.workload(), lab.context))
    denied(lambda: lab.issuer.issue(lab.access(), bad_workload, lab.context))
    denied(lambda: lab.issuer.issue(lab.workload(), lab.access(), lab.context))
    denied(lambda: lab.issuer.issue(cast(str, ACTOR_A), lab.workload(), lab.context))


def assertion_claims(lab: Harness) -> dict[str, object]:
    # Adversarial test-only decode of locally generated proof, not authority.
    segment = lab.issue().split(".")[1]
    return json.loads(base64.urlsafe_b64decode(segment + "=" * (-len(segment) % 4)))


@pytest.mark.parametrize(
    "payload_changes",
    [
        {"iss": "foreign"},
        {"aud": [ASSERTION.audience]},
        {"aud": "other"},
        {"principal": "bad-id"},
        {"principal": ACTOR_A.upper().replace("1", "A")},
        {"workload": "gateway-b"},
        {"workload_jti": RUN},
        {"workload_exp": NOW + 39},
        {"workload_iat": NOW - 1},
        {"workload_iat": True},
        {"source_iat": NOW + 1},
        {"source_iat": NOW - 301},
        {"source_iat": True},
        {"op": "grant.write"},
        {"space": OTHER},
        {"run": RUN},
        {"nonce": OTHER},
        {"intent": "0" * 64},
        {"v": True},
        {"v": 2},
        {"source_exp": NOW + 39},
        {"source_exp": NOW + 1000},
        {"iat": True},
        {"iat": NOW + 1},
        {"nbf": NOW + 1},
        {"exp": NOW},
        {"exp": NOW + 41},
        {"exp": 2**53},
        {"exp": float(NOW + 40)},
        {"exp": str(NOW + 40)},
        {"extra": {"role": "admin"}},
    ],
)
def test_p4_signed_assertion_mismatches(lab: Harness, payload_changes: dict[str, object]) -> None:
    payload = assertion_claims(lab)
    proof = signed(lab.keys[2], ASSERTION, payload | payload_changes)
    denied(lambda: lab.verify(proof))


@pytest.mark.parametrize(
    "missing",
    [
        "iss",
        "aud",
        "principal",
        "workload",
        "workload_jti",
        "workload_iat",
        "workload_exp",
        "source_iat",
        "op",
        "space",
        "nonce",
        "intent",
        "v",
        "source_exp",
        "iat",
        "nbf",
        "exp",
    ],
)
def test_p4_missing_assertion_claim(lab: Harness, missing: str) -> None:
    payload = assertion_claims(lab)
    del payload[missing]
    denied(lambda: lab.verify(signed(lab.keys[2], ASSERTION, payload)))


def test_p4_wrong_signature_tamper_and_headers(lab: Harness) -> None:
    payload = assertion_claims(lab)
    for wrong in (
        signed(lab.keys[3], ASSERTION, payload),
        signed(lab.keys[2], ASSERTION, payload, kid="other"),
        signed(lab.keys[2], ASSERTION, payload, typ=ACCESS.typ),
        signed(lab.keys[2], ASSERTION, payload, jku="https://example.test/keys"),
        jwt.encode(payload, "synthetic-hmac-test-string-only-32", algorithm="HS256"),
        jwt.encode(payload, "", algorithm="none"),
    ):
        denied(lambda wrong=wrong: lab.verify(wrong))
    proof = lab.issue()
    header, _, signature = proof.split(".")
    replacement = (
        base64.urlsafe_b64encode(json.dumps(payload | {"principal": ACTOR_B}).encode())
        .rstrip(b"=")
        .decode()
    )
    denied(lambda: lab.verify(f"{header}.{replacement}.{signature}"))
    assert lab.verify(proof).principal == ACTOR_A


def test_p4_duplicate_nonobject_depth_size_and_encoding(lab: Harness) -> None:
    payload = assertion_claims(lab)
    encoded = json.dumps(payload)
    for raw in (
        encoded[:-1] + ',"iss":"foreign"}',
        encoded[:-1] + ',"iss":' + json.dumps(ASSERTION.issuer) + "}",
        "[]",
        "null",
        '{"x":NaN}',
        '{"x":' + "[" * 18 + "0" + "]" * 18 + "}",
    ):
        token = jwt.api_jws.encode(
            raw.encode(),
            lab.keys[2],
            algorithm="RS256",
            headers={"typ": ASSERTION.typ, "kid": ASSERTION.kid},
        )
        denied(lambda token=token: lab.verify(token))
    proof = lab.issue()
    header, body, signature = proof.split(".")
    for wrong in (
        "",
        "a" * 8193,
        f"{header}=.{body}.{signature}",
        f"{header}.{body}.{signature}=",
        f"{header}.{body}!{signature}",
        proof + ".more",
    ):
        denied(lambda wrong=wrong: lab.verify(wrong))
    assert lab.verify(proof).principal == ACTOR_A


def test_p5_exact_expiry_bounds_and_shortened_workload(lab: Harness) -> None:
    source = lab.access(exp=NOW + 10)
    workload = lab.workload(exp=NOW + 6)
    proof = lab.issuer.issue(source, workload, lab.context)
    lab.clock.now = NOW + 5
    result = lab.recipient.verify(proof, workload, lab.context)
    assert result.source_expires_at == NOW + 10
    assert result.workload_expires_at == NOW + 6
    assert result.expires_at == NOW + 6
    other = replace(lab.context, nonce=RUN)
    lab.clock.now = NOW
    proof = lab.issuer.issue(source, workload, other)
    lab.clock.now = NOW + 6
    denied(lambda: lab.recipient.verify(proof, workload, other))


def test_p5_assertion_ttl_caps_source_and_workload(lab: Harness) -> None:
    access = lab.access(exp=NOW + 120)
    workload = lab.workload(exp=NOW + 120)
    proof = lab.issuer.issue(access, workload, lab.context)
    result = lab.recipient.verify(proof, workload, lab.context)
    assert result.expires_at == NOW + 60


def test_p6_replay_and_resigned_same_nonce(lab: Harness) -> None:
    proof = lab.issue()
    assert lab.verify(proof).principal == ACTOR_A
    denied(lambda: lab.verify(proof))
    denied(lambda: lab.verify(lab.issue()))
    other = replace(lab.context, nonce=RUN)
    proof = lab.issuer.issue(lab.access(), lab.workload(), other)
    assert lab.verify(proof, other).principal == ACTOR_A


def test_p6_concurrent_only_one_accept(lab: Harness) -> None:
    proof, workload = lab.issue(), lab.workload()
    barrier = Barrier(2)

    def attempt() -> bool:
        barrier.wait(timeout=3)
        try:
            lab.recipient.verify(proof, workload, lab.context)
        except DelegationDenied:
            return False
        return True

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = [executor.submit(attempt) for _ in range(2)]
        assert sorted(item.result(timeout=3) for item in results) == [False, True]


def test_p7_bounded_window_no_live_eviction_and_clock_rollback(lab: Harness) -> None:
    recipient = DelegationVerifier(
        lab.keys[1].public_key(), lab.keys[2].public_key(), lab.clock, ReplayWindow(1)
    )
    proof = lab.issue()
    recipient.verify(proof, lab.workload(), lab.context)
    ctx = replace(lab.context, nonce=str(uuid4()))
    another = lab.issuer.issue(lab.access(), lab.workload(), ctx)
    denied(lambda: recipient.verify(another, lab.workload(), ctx))
    denied(lambda: recipient.verify(proof, lab.workload(), lab.context))
    lab.clock.now += 40
    access = lab.access(iat=lab.clock.now, nbf=lab.clock.now, exp=lab.clock.now + 40)
    workload = lab.workload(iat=lab.clock.now, nbf=lab.clock.now, exp=lab.clock.now + 40)
    new = lab.issuer.issue(access, workload, ctx)
    assert recipient.verify(new, workload, ctx).context == ctx
    lab.clock.now = NOW
    denied(lambda: recipient.verify(proof, lab.workload(), lab.context))


def test_p8_unavailable_clock_store_signer_and_no_context_leaks(
    lab: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    proof = lab.issue()

    def unavailable(*args: object, **kwargs: object):
        raise RuntimeError("sensitive synthetic detail")

    monkeypatch.setattr(ReplayWindow, "consume", unavailable)
    denied(lambda: lab.verify(proof))
    monkeypatch.setattr(jwt, "encode", unavailable)
    denied(lab.issue)
    lab.clock.now = cast(int, True)
    denied(lambda: lab.verify(proof))
    denied(lab.issue)


def test_p7_clock_regression_after_expired_nonce_removed(lab: Harness) -> None:
    proof = lab.issue()
    assert lab.verify(proof).principal == ACTOR_A
    lab.clock.now = NOW + 40
    access = lab.access(iat=NOW + 40, nbf=NOW + 40, exp=NOW + 80)
    workload = lab.workload(iat=NOW + 40, nbf=NOW + 40, exp=NOW + 80)
    ctx = replace(lab.context, nonce=RUN)
    new = lab.issuer.issue(access, workload, ctx)
    assert lab.recipient.verify(new, workload, ctx).context == ctx
    lab.clock.now = NOW
    denied(lambda: lab.verify(proof))


def test_p9_constructed_scopes_revalidated_and_trust_roots_distinct(lab: Harness) -> None:
    ctx = replace(lab.context)
    object.__setattr__(ctx, "space", "invalid")
    denied(lambda: lab.issuer.issue(lab.access(), lab.workload(), ctx))
    proof = lab.issue()
    denied(lambda: lab.recipient.verify(proof, lab.workload(), ctx))
    assert lab.verify(proof).principal == ACTOR_A
    with pytest.raises(ValueError, match="Trust roots must differ"):
        DelegationIssuer(
            lab.keys[0].public_key(), lab.keys[0].public_key(), lab.keys[2], lab.bindings, lab.clock
        )
    with pytest.raises(ValueError, match="Trust roots must differ"):
        DelegationVerifier(
            lab.keys[1].public_key(), lab.keys[1].public_key(), lab.clock, ReplayWindow()
        )
    with pytest.raises(ValueError, match="Invalid replay capacity"):
        ReplayWindow(257)


def test_p9_maximum_integer_deadline_without_overflow(lab: Harness) -> None:
    lab.clock.now = 2**53 - 3
    access = lab.access(iat=lab.clock.now, nbf=lab.clock.now, exp=2**53 - 1)
    workload = lab.workload(iat=lab.clock.now, nbf=lab.clock.now, exp=2**53 - 1)
    proof = lab.issuer.issue(access, workload, lab.context)
    assert lab.recipient.verify(proof, workload, lab.context).expires_at == 2**53 - 1


def test_p4_duplicate_header_signed_with_real_key(lab: Harness) -> None:
    proof = lab.issue()
    _, body, _ = proof.split(".")
    # A cryptographically valid signature must not excuse ambiguous JOSE structure.
    header_raw = (
        '{"alg":"RS256","alg":"RS256","typ":'
        + json.dumps(ASSERTION.typ)
        + ',"kid":'
        + json.dumps(ASSERTION.kid)
        + "}"
    )
    header = base64.urlsafe_b64encode(header_raw.encode("ascii")).rstrip(b"=").decode("ascii")
    signing_input = f"{header}.{body}".encode("ascii")
    signature = lab.keys[2].sign(signing_input, padding.PKCS1v15(), hashes.SHA256())
    encoded = base64.urlsafe_b64encode(signature).rstrip(b"=").decode("ascii")
    denied(lambda: lab.verify(f"{header}.{body}.{encoded}"))
    assert lab.verify(proof).principal == ACTOR_A


def test_p4_untrusted_workload_does_not_poison_nonce(lab: Harness) -> None:
    proof = lab.issue()
    wrong = signed(lab.keys[3], WORKLOAD, source_claims(WORKLOAD))
    denied(lambda: lab.recipient.verify(proof, wrong, lab.context))
    denied(lambda: lab.recipient.verify(proof, "", lab.context))
    assert lab.verify(proof).principal == ACTOR_A


def test_p8_verification_failure_is_generic_and_does_not_consume(
    lab: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    proof = lab.issue()

    def unavailable(*args: object, **kwargs: object):
        raise RuntimeError("internal fixture detail")

    with monkeypatch.context() as patch:
        patch.setattr(jwt, "decode", unavailable)
        denied(lab.issue)
        denied(lambda: lab.verify(proof))
    assert lab.verify(proof).principal == ACTOR_A


def test_p8_clock_outside_numeric_domain(lab: Harness) -> None:
    proof = lab.issue()
    for now in (-1, 2**53, cast(int, 1.5), cast(int, "invalid")):
        lab.clock.now = now
        denied(lab.issue)
        denied(lambda: lab.verify(proof))


@pytest.mark.parametrize("field", ["iss", "aud", "sub", "jti", "iat", "nbf", "exp"])
def test_p3_missing_source_fields(lab: Harness, field: str) -> None:
    for profile, key_index in ((ACCESS, 0), (WORKLOAD, 1)):
        claims = source_claims(profile)
        del claims[field]
        malformed = signed(lab.keys[key_index], profile, claims)
        access = malformed if profile is ACCESS else lab.access()
        workload = malformed if profile is WORKLOAD else lab.workload()
        denied(
            lambda access=access, workload=workload: lab.issuer.issue(access, workload, lab.context)
        )


def test_p3_workload_not_confused_for_actor_even_if_valid(lab: Harness) -> None:
    ctx = replace(lab.context, operation="run.read", run=RUN)
    proof = lab.issuer.issue(lab.access(), lab.workload(sub="gateway-b"), ctx)
    result = lab.recipient.verify(proof, lab.workload(sub="gateway-b"), ctx)
    assert result.principal == ACTOR_A
    assert result.workload == "gateway-b"
    assert result.context == ctx


def test_p7_reissue_after_short_proof_expiry_same_source_still_rejected(lab: Harness) -> None:
    access = lab.access(exp=NOW + 120)
    workload = lab.workload(exp=NOW + 120)
    proof = lab.issuer.issue(access, workload, lab.context)
    assert lab.recipient.verify(proof, workload, lab.context).expires_at == NOW + 60
    lab.clock.now = NOW + 60
    reissued = lab.issuer.issue(access, workload, lab.context)
    # A newly signed short assertion must not defeat the live source nonce window.
    denied(lambda: lab.recipient.verify(reissued, workload, lab.context))


def test_p7_first_attempt_after_expiry_observes_clock_before_denial(lab: Harness) -> None:
    proof = lab.issue()
    lab.clock.now = NOW + 40
    denied(lambda: lab.verify(proof))
    # Even without any previous successful consume, rollback must not resurrect it.
    lab.clock.now = NOW
    denied(lambda: lab.verify(proof))


@pytest.mark.parametrize("malformed", [False, True, 0, "not-consumed", object()])
def test_p8_malformed_replay_store_return_denied(
    lab: Harness, monkeypatch: pytest.MonkeyPatch, malformed: object
) -> None:
    proof = lab.issue()
    with monkeypatch.context() as patch:
        patch.setattr(ReplayWindow, "consume", lambda *args: malformed)
        denied(lambda: lab.verify(proof))
    assert lab.verify(proof).principal == ACTOR_A


def test_p7_concurrent_new_observation_never_permits_stale_consume(lab: Harness) -> None:
    window = ReplayWindow()
    window.observe(NOW)
    # Another request (even denied by crypto) can advance the trusted observation.
    window.observe(NOW + 1)
    with pytest.raises(ValueError, match="Replay rejected"):
        window.consume(lab.context.nonce, NOW + 40, NOW)
    # The rejected stale consume did not burn the nonce.
    window.consume(lab.context.nonce, NOW + 40, NOW + 1)


def test_p8_malformed_observation_is_not_a_success(
    lab: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    proof = lab.issue()
    with monkeypatch.context() as patch:
        patch.setattr(ReplayWindow, "observe", lambda *args: False)
        denied(lambda: lab.verify(proof))
    assert lab.verify(proof).principal == ACTOR_A


def test_p3_workload_credential_renewal_same_tuple_cannot_substitute(lab: Harness) -> None:
    proof = lab.issue()
    lab.clock.now = NOW + 10
    replacement = lab.workload(iat=NOW + 10, nbf=NOW + 10)
    denied(lambda: lab.recipient.verify(proof, replacement, lab.context))
    assert lab.verify(proof).principal == ACTOR_A


def test_p4_proof_cannot_predate_authenticated_workload_issuance(lab: Harness) -> None:
    payload = assertion_claims(lab)
    older = signed(lab.keys[2], ASSERTION, payload | {"iat": NOW - 10, "nbf": NOW - 10})
    denied(lambda: lab.verify(older))
    assert lab.verify(lab.issue()).principal == ACTOR_A


def test_p7_expiry_during_verification_never_returns_receipt(lab: Harness) -> None:
    proof = lab.issue()
    ticks = iter((NOW, NOW + 40))
    verifier = replace(lab.recipient, clock=lambda: next(ticks))
    denied(lambda: verifier.verify(proof, lab.workload(), lab.context))
    denied(lambda: lab.verify(proof))  # original clock now appears stale


@pytest.mark.parametrize(
    ("operation", "run", "golden"),
    [
        ("space.read", None, "88462838ca658ff8976f9e7de3b1cb3bb0474169811182a39f8088756a8cc58c"),
        ("run.read", RUN, "cd32db700df0a1e682fc9a3f1ff889aff99135e56d24e064219417fc3302790c"),
    ],
)
def test_p2_canonical_intent_fixed_independent_golden(
    lab: Harness, operation: str, run: str | None, golden: str
) -> None:
    ctx = replace(lab.context, operation=operation, run=run)
    proof = lab.issuer.issue(lab.access(), lab.workload(), ctx)
    assert lab.verify(proof, ctx).intent == golden

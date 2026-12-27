"""AO032 W1-W10: real mutual TLS between separate local processes, synthetic identities.

Written with unittest so that the same file runs under pytest in CI and under a bare
Python 3.12 with the pinned cryptography package. Every key lives in a temporary directory.
"""

from __future__ import annotations

import contextlib
import json
import os
import selectors
import socket
import ssl
import subprocess
import sys
import tempfile
import unittest
from collections.abc import Generator, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

SERVICE = Path(__file__).resolve().parents[1] / "topology" / "mutual_tls_service.py"
DOMAIN = "ao-lab.test"
CLIENT = ExtendedKeyUsageOID.CLIENT_AUTH
SERVER = ExtendedKeyUsageOID.SERVER_AUTH
OBSERVATIONS: list[dict[str, object]] = []


def uri(role: str) -> str:
    return f"spiffe://{DOMAIN}/workload/{role}"


def common_name(value: str) -> x509.Name:
    return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, value)])


def key_usage(*, authority: bool) -> x509.KeyUsage:
    return x509.KeyUsage(
        digital_signature=not authority,
        content_commitment=False,
        key_encipherment=False,
        data_encipherment=False,
        key_agreement=False,
        key_cert_sign=authority,
        crl_sign=authority,
        encipher_only=False,
        decipher_only=False,
    )


class LabCa:
    """Ephemeral CA; its private key stays in this test process memory."""

    def __init__(self) -> None:
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.name = common_name("ao-lab-ca")
        now = datetime.now(UTC)
        ski = x509.SubjectKeyIdentifier.from_public_key(self.key.public_key())
        self.certificate = (
            x509.CertificateBuilder()
            .subject_name(self.name)
            .issuer_name(self.name)
            .public_key(self.key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - timedelta(days=2))
            .not_valid_after(now + timedelta(days=2))
            .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
            .add_extension(key_usage(authority=True), critical=True)
            .add_extension(ski, critical=False)
            .sign(self.key, hashes.SHA256())
        )

    def issue(
        self,
        directory: Path,
        role: str,
        purpose: x509.ObjectIdentifier,
        *,
        uris: Sequence[str] | None = None,
        subject: str | None = None,
        starts: timedelta = timedelta(minutes=-5),
        ends: timedelta = timedelta(minutes=30),
        trust: LabCa | None = None,
    ) -> Path:
        directory.mkdir(mode=0o700)
        key = ec.generate_private_key(ec.SECP256R1())
        now = datetime.now(UTC)
        names: list[x509.GeneralName] = [x509.DNSName(f"{role}.{DOMAIN}")]
        identities = [uri(role)] if uris is None else uris
        names += [x509.UniformResourceIdentifier(value) for value in identities]
        issuer_key = x509.AuthorityKeyIdentifier.from_issuer_public_key(self.key.public_key())
        ski = x509.SubjectKeyIdentifier.from_public_key(key.public_key())
        certificate = (
            x509.CertificateBuilder()
            .subject_name(common_name(subject or role))
            .issuer_name(self.name)
            .public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now + starts)
            .not_valid_after(now + ends)
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .add_extension(key_usage(authority=False), critical=True)
            .add_extension(x509.ExtendedKeyUsage([purpose]), critical=False)
            .add_extension(x509.SubjectAlternativeName(names), critical=False)
            .add_extension(issuer_key, critical=False)
            .add_extension(ski, critical=False)
            .sign(self.key, hashes.SHA256())
        )
        pem = serialization.Encoding.PEM
        private = key.private_bytes(
            pem, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
        )
        (directory / "key.pem").touch(mode=0o600)
        (directory / "key.pem").write_bytes(private)
        (directory / "cert.pem").write_bytes(certificate.public_bytes(pem))
        (directory / "ca.pem").write_bytes((trust or self).certificate.public_bytes(pem))
        return directory


@dataclass
class Running:
    process: subprocess.Popen[str]
    port: int

    def event(self) -> dict[str, object]:
        assert self.process.stdout is not None
        with selectors.DefaultSelector() as selector:
            selector.register(self.process.stdout, selectors.EVENT_READ)
            assert selector.select(timeout=5), "no server event within bound"
        return json.loads(self.process.stdout.readline())


def command(mode: str, role: str, material: Path, *extra: str) -> list[str]:
    script = [sys.executable, "-I", "-B", str(SERVICE), mode, role]
    return [*script, "--material", str(material), *extra]


@contextlib.contextmanager
def serving(role: str, material: Path) -> Generator[Running]:
    process = subprocess.Popen(
        command("serve", role, material),
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
        bufsize=1,
    )
    running = Running(process, 0)
    try:
        started = running.event()
        assert started["event"] == "listening" and started["role"] == role
        port = started["port"]
        assert isinstance(port, int)
        running.port = port
        yield running
    finally:
        process.terminate()
        try:
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=3)
        if process.stdout is not None:
            process.stdout.close()


def verified_call(
    role: str, port: int, material: Path, path: str = "/workload"
) -> dict[str, object]:
    """The legitimate client: a separate process that verifies the server."""
    result = subprocess.run(
        command("call", role, material, "--port", str(port), "--path", path),
        capture_output=True,
        text=True,
        timeout=10,
        check=False,
    )
    return json.loads(result.stdout)


def hostile_call(
    port: int,
    material: Path | None,
    *,
    path: str = "/workload",
    headers: str = "",
    maximum: ssl.TLSVersion = ssl.TLSVersion.TLSv1_3,
) -> bytes:
    """A caller that skips server checks, so only the server can refuse it.

    In TLS 1.3 the client side may finish first; what counts is application data received.
    """
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    context.check_hostname = False
    context.verify_mode = ssl.CERT_NONE
    context.maximum_version = maximum
    if material is not None:
        context.load_cert_chain(material / "cert.pem", material / "key.pem")
    received = b""
    with contextlib.suppress(OSError):
        with socket.create_connection(("127.0.0.1", port), timeout=5) as raw:
            with context.wrap_socket(raw) as secured:
                request = f"GET {path} HTTP/1.1\r\nHost: lab\r\n{headers}\r\n"
                secured.sendall(request.encode("ascii"))
                while chunk := secured.recv(4096):
                    received += chunk
    return received


class MutualTlsTest(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory(prefix="ao032-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.ca = LabCa()
        self.gateway = self.ca.issue(self.root / "gateway", "gateway", CLIENT)
        self.authority = self.ca.issue(self.root / "authority", "authority", SERVER)

    def observe(self, case: str, side: str, result: object) -> None:
        OBSERVATIONS.append({"case": case, "refused_or_admitted_by": side, "observed": result})

    def assert_still_serves_gateway(self, server: Running) -> None:
        self.assertEqual(verified_call("authority", server.port, self.gateway)["status"], 200)
        self.assertEqual(server.event()["event"], "workload_admitted")

    def assert_handshake_refused(
        self,
        case: str,
        material: Path | None,
        reason: str,
        maximum: ssl.TLSVersion = ssl.TLSVersion.TLSv1_3,
    ) -> None:
        with serving("authority", self.authority) as server:
            self.assertEqual(hostile_call(server.port, material, maximum=maximum), b"")
            event = server.event()
            self.observe(case, "server", event)
            self.assertEqual(event, {"event": "handshake_refused", "reason": reason})
            self.assert_still_serves_gateway(server)

    def assert_workload_refused(self, case: str, material: Path, caller: str | None) -> None:
        with serving("authority", self.authority) as server:
            response = hostile_call(server.port, material)
            event = server.event()
            self.observe(case, "server", event)
            self.assertTrue(response.startswith(b"HTTP/1.0 403"), response)
            self.assertNotIn(b"caller", response)
            self.assertEqual(event, {"event": "workload_refused", "caller": caller})
            self.assert_still_serves_gateway(server)

    def assert_server_refused(self, case: str, material: Path, reason: str) -> None:
        with serving("authority", material) as server:
            result = verified_call("authority", server.port, self.gateway)
            self.observe(case, "client", result)
            self.assertEqual(result["outcome"], "refused")
            self.assertIn(reason, str(result["reason"]))
            self.assertEqual(server.event()["event"], "handshake_refused")

    def test_w1_valid_identities_authenticate_each_other(self) -> None:
        identity = self.ca.issue(self.root / "identity", "identity", SERVER)
        for role, material in (("identity", identity), ("authority", self.authority)):
            with self.subTest(role=role), serving(role, material) as server:
                result = verified_call(role, server.port, self.gateway)
                event = server.event()
                self.observe(f"w1_gateway_to_{role}", "both", {"client": result, "server": event})
                self.assertEqual(
                    result,
                    {
                        "outcome": "response",
                        "status": 200,
                        "body": {"role": role, "caller": uri("gateway")},
                        "server": uri(role),
                        "tls": "TLSv1.3",
                    },
                )
                self.assertEqual(event, {"event": "workload_admitted", "caller": uri("gateway")})

    def test_w2_missing_client_certificate_is_refused(self) -> None:
        self.assert_handshake_refused(
            "w2_no_certificate", None, "PEER_DID_NOT_RETURN_A_CERTIFICATE"
        )

    def test_w3_untrusted_issuer_with_identical_names_is_refused(self) -> None:
        rogue = LabCa().issue(self.root / "rogue", "gateway", CLIENT)
        # Same issuer name but another key: the chain cannot be built to the pinned CA.
        self.assert_handshake_refused(
            "w3_rogue_ca", rogue, "unable to get local issuer certificate"
        )

    def test_w4_certificate_outside_validity_is_refused(self) -> None:
        expired = self.ca.issue(
            self.root / "expired",
            "gateway",
            CLIENT,
            starts=timedelta(hours=-2),
            ends=timedelta(hours=-1),
        )
        future = self.ca.issue(
            self.root / "future",
            "gateway",
            CLIENT,
            starts=timedelta(hours=1),
            ends=timedelta(hours=2),
        )
        self.assert_handshake_refused("w4_expired", expired, "certificate has expired")
        self.assert_handshake_refused("w4_not_yet_valid", future, "certificate is not yet valid")

    def test_w5_server_certificate_cannot_act_as_client(self) -> None:
        wrong = self.ca.issue(self.root / "wrong", "gateway", SERVER)
        self.assert_handshake_refused("w5_wrong_purpose", wrong, "unsuitable certificate purpose")

    def test_w6_trusted_but_unlisted_or_ambiguous_workload_is_refused(self) -> None:
        cases: tuple[tuple[str, str, list[str], str | None], ...] = (
            ("w6_other_workload", "identity", [uri("identity")], uri("identity")),
            ("w6_common_name_spoof", "worker", [uri("worker")], uri("worker")),
            ("w6_no_uri", "gateway", [], None),
            ("w6_two_uris", "gateway", [uri("gateway"), uri("worker")], None),
        )
        for case, role, uris, caller in cases:
            with self.subTest(case=case):
                material = self.ca.issue(
                    self.root / case, role, CLIENT, uris=uris, subject="gateway"
                )
                self.assert_workload_refused(case, material, caller)

    def test_w7_client_refuses_an_unverified_server(self) -> None:
        rogue = LabCa().issue(self.root / "rogue", "authority", SERVER, trust=self.ca)
        self.assert_server_refused("w7_rogue_ca", rogue, "unable to get local issuer certificate")
        other = self.ca.issue(self.root / "other", "identity", SERVER)
        self.assert_server_refused("w7_other_service", other, "Hostname mismatch")
        expired = self.ca.issue(
            self.root / "expired",
            "authority",
            SERVER,
            starts=timedelta(hours=-2),
            ends=timedelta(hours=-1),
        )
        self.assert_server_refused("w7_expired", expired, "certificate has expired")

    def test_w7_client_requires_the_exact_server_workload(self) -> None:
        # Trusted CA, valid dates and the right DNS name: only the URI check can refuse these.
        cases: tuple[tuple[str, list[str]], ...] = (
            ("w7_wrong_uri", [uri("identity")]),
            ("w7_no_uri", []),
            ("w7_two_uris", [uri("authority"), uri("identity")]),
        )
        for case, uris in cases:
            with self.subTest(case=case):
                material = self.ca.issue(self.root / case, "authority", SERVER, uris=uris)
                with serving("authority", material) as server:
                    result = verified_call("authority", server.port, self.gateway)
                    self.observe(case, "client", result)
                    self.assertEqual(
                        result, {"outcome": "refused", "reason": "unexpected server workload"}
                    )
                    # The next event belongs to this second caller, which skips server checks:
                    # the handshake works and the refusing client never sent a request.
                    self.assertIn(b"200", hostile_call(server.port, self.gateway)[:16])
                    self.assertEqual(server.event()["event"], "workload_admitted")

    def test_w8_older_protocol_and_plaintext_are_refused(self) -> None:
        self.assert_handshake_refused(
            "w8_tls12", self.gateway, "UNSUPPORTED_PROTOCOL", maximum=ssl.TLSVersion.TLSv1_2
        )
        with serving("authority", self.authority) as server:
            with socket.create_connection(("127.0.0.1", server.port), timeout=5) as raw:
                raw.sendall(b"GET /workload HTTP/1.1\r\nHost: lab\r\n\r\n")
                with contextlib.suppress(OSError):
                    self.assertNotIn(b"HTTP/", raw.recv(4096))
            event = server.event()
            self.observe("w8_plaintext", "server", event)
            self.assertEqual(event, {"event": "handshake_refused", "reason": "HTTP_REQUEST"})
            self.assert_still_serves_gateway(server)

    def test_w9_valid_workload_cannot_declare_a_user(self) -> None:
        with serving("authority", self.authority) as server:
            response = hostile_call(
                server.port,
                self.gateway,
                path="/user-operation",
                headers="X-Principal: synthetic-user\r\n",
            )
            event = server.event()
            self.observe("w9_declared_principal", "server", event)
            self.assertTrue(response.startswith(b"HTTP/1.0 401"), response)
            self.assertNotIn(b"synthetic-user", response)
            self.assertEqual(event, {"event": "user_proof_missing", "caller": uri("gateway")})

    def test_w10_missing_material_fails_before_binding(self) -> None:
        """An occupied port tells both failures apart: reaching bind reports the port instead."""
        with socket.create_server(("127.0.0.1", 0)) as occupied:
            port = str(occupied.getsockname()[1])

            def start(material: Path) -> subprocess.CompletedProcess[str]:
                return subprocess.run(
                    command("serve", "authority", material, "--port", port),
                    capture_output=True,
                    text=True,
                    timeout=10,
                    check=False,
                )

            complete = start(self.authority)
            self.assertNotEqual(complete.returncode, 0)
            self.assertIn("Address already in use", complete.stderr)

            for name in ("ca.pem", "cert.pem", "key.pem"):
                with self.subTest(missing=name):
                    material = self.ca.issue(self.root / f"no-{name}", "authority", SERVER)
                    (material / name).unlink()
                    result = start(material)
                    failure = result.stderr.strip().splitlines()[-1]
                    self.observe(
                        f"w10_missing_{name}",
                        "server",
                        {"exit": result.returncode, "failure": failure},
                    )
                    self.assertNotEqual(result.returncode, 0)
                    self.assertEqual(result.stdout, "")
                    self.assertTrue(failure.startswith("FileNotFoundError"), failure)
                    self.assertNotIn("Address already in use", result.stderr)


def tearDownModule() -> None:
    """Optionally keep the sanitized observations; no key or certificate is included."""
    destination = os.environ.get("AO032_OBSERVATIONS")
    if destination:
        Path(destination).write_text(json.dumps(OBSERVATIONS, indent=2, sort_keys=True) + "\n")


if __name__ == "__main__":
    unittest.main()

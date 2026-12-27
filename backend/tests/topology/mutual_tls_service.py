"""AO032 local mutual TLS lab process; not the Agent Office backend or a product API.

A workload identity only names the calling process. It is never a user, a grant
or a reason to trust a Principal declared by the caller.
"""

from __future__ import annotations

import argparse
import json
import ssl
import sys
from collections.abc import Mapping
from http.client import HTTPSConnection
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from socket import socket
from typing import Any

HOST = "127.0.0.1"
DOMAIN = "ao-lab.test"
TIMEOUT = 2
# Exact callers per private service. Being signed by the lab CA is not enough.
ALLOWED_CALLERS: Mapping[str, frozenset[str]] = {
    "identity": frozenset({"gateway"}),
    "authority": frozenset({"gateway"}),
}


def workload_uri(role: str) -> str:
    return f"spiffe://{DOMAIN}/workload/{role}"


def dns_name(role: str) -> str:
    return f"{role}.{DOMAIN}"


def emit(**event: object) -> None:
    print(json.dumps(event, sort_keys=True), flush=True)


def tls_context(purpose: ssl.Purpose, material: Path) -> ssl.SSLContext:
    """Verified TLS 1.3 in both directions, trusting only the given lab CA."""
    server_side = purpose is ssl.Purpose.CLIENT_AUTH
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER if server_side else ssl.PROTOCOL_TLS_CLIENT)
    context.minimum_version = ssl.TLSVersion.TLSv1_3
    context.verify_mode = ssl.CERT_REQUIRED
    context.verify_flags |= ssl.VERIFY_X509_STRICT
    context.load_verify_locations(cafile=material / "ca.pem")
    context.load_cert_chain(material / "cert.pem", material / "key.pem")
    return context


def peer_uri(connection: ssl.SSLSocket) -> str | None:
    """Return the single URI SAN of an already verified peer; ambiguity is no identity."""
    certificate = connection.getpeercert() or {}
    names: Any = certificate.get("subjectAltName", ())
    uris = [entry[1] for entry in names if entry[0] == "URI"]
    return str(uris[0]) if len(uris) == 1 else None


def refusal(error: OSError) -> str:
    if isinstance(error, ssl.SSLCertVerificationError):
        return error.verify_message
    if isinstance(error, ssl.SSLError):
        return error.reason or type(error).__name__
    return type(error).__name__


class MutualTlsServer(HTTPServer):
    def __init__(self, role: str, port: int, material: Path) -> None:
        self.role = role
        self.callers = {workload_uri(caller) for caller in ALLOWED_CALLERS[role]}
        self.tls = tls_context(ssl.Purpose.CLIENT_AUTH, material)
        super().__init__((HOST, port), MutualTlsHandler)

    def get_request(self) -> tuple[socket, tuple[str, int]]:
        connection, address = super().get_request()
        connection.settimeout(TIMEOUT)
        try:
            return self.tls.wrap_socket(connection, server_side=True), address
        except OSError as error:
            connection.close()
            emit(event="handshake_refused", reason=refusal(error))
            raise  # The base server drops the connection; no handler ever runs.


class MutualTlsHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return

    def _reply(self, status: int, body: dict[str, object]) -> None:
        payload = json.dumps(body, sort_keys=True).encode("utf-8")
        self.close_connection = True
        self.send_response_only(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self) -> None:
        assert isinstance(self.server, MutualTlsServer)
        assert isinstance(self.connection, ssl.SSLSocket)
        caller = peer_uri(self.connection)
        if caller not in self.server.callers:
            emit(event="workload_refused", caller=caller)
            self._reply(403, {"status": "workload_refused"})
        elif self.path == "/workload":
            emit(event="workload_admitted", caller=caller)
            self._reply(200, {"role": self.server.role, "caller": caller})
        elif self.path == "/user-operation":
            # No user proof exists in this lab, whatever headers the workload sends.
            emit(event="user_proof_missing", caller=caller)
            self._reply(401, {"status": "user_proof_required"})
        else:
            self._reply(404, {"status": "not_found"})


def call(target: str, port: int, material: Path, path: str) -> int:
    """Connect to loopback but verify the certificate against the target's own name."""
    context = tls_context(ssl.Purpose.SERVER_AUTH, material)
    try:
        with socket() as raw:
            raw.settimeout(TIMEOUT)
            raw.connect((HOST, port))
            with context.wrap_socket(raw, server_hostname=dns_name(target)) as secured:
                version = secured.version()  # Unavailable once the response closes the socket.
                server = peer_uri(secured)
                if server != workload_uri(target):
                    emit(outcome="refused", reason="unexpected server workload")
                    return 1
                connection = HTTPSConnection(dns_name(target), port, context=context)
                connection.sock = secured
                connection.request("GET", path)
                response = connection.getresponse()
                emit(
                    outcome="response",
                    status=response.status,
                    body=json.loads(response.read()),
                    server=server,
                    tls=version,
                )
                return 0
    except OSError as error:
        emit(outcome="refused", reason=refusal(error))
        return 1


def main() -> int:
    parser = argparse.ArgumentParser(description="Local mutual TLS lab process")
    parser.add_argument("mode", choices=("serve", "call"))
    parser.add_argument("role", choices=tuple(ALLOWED_CALLERS))
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--material", type=Path, required=True)
    parser.add_argument("--path", default="/workload")
    arguments = parser.parse_args()
    if arguments.mode == "call":
        return call(arguments.role, arguments.port, arguments.material, arguments.path)
    with MutualTlsServer(arguments.role, arguments.port, arguments.material) as server:
        emit(event="listening", role=arguments.role, port=server.server_port)
        server.serve_forever(poll_interval=0.1)
    return 0


if __name__ == "__main__":
    sys.exit(main())

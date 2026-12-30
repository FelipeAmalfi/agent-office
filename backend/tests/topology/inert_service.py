"""Local inert process probe; not the Agent Office backend or a product API."""

from __future__ import annotations

import argparse
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from socket import socket

ROLES = ("gateway", "identity", "authority")


class ProbeServer(HTTPServer):
    def __init__(self, host: str, port: int, role: str) -> None:
        self.role = role
        super().__init__((host, port), ProbeHandler)

    def get_request(self) -> tuple[socket, tuple[str, int]]:
        connection, address = super().get_request()
        connection.settimeout(2)
        return connection, address


class ProbeHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        # No request metadata or bodies in this intentionally inert lab.
        return

    def _reply(self, status: int, body: dict[str, str]) -> None:
        payload = json.dumps(body, separators=(",", ":")).encode("utf-8")
        self.close_connection = True
        self.send_response_only(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(payload)

    def do_GET(self) -> None:
        assert isinstance(self.server, ProbeServer)
        if self.path == "/health":
            self._reply(200, {"role": self.server.role, "status": "alive"})
        elif self.path == "/ready":
            # Nothing in this lab verifies the real application prerequisites.
            self._reply(503, {"role": self.server.role, "status": "not_configured"})
        else:
            self._reply(404, {"status": "not_found"})

    def send_error(self, code: int, message: str | None = None, explain: str | None = None) -> None:
        if code == 501:
            self._reply(405, {"status": "method_not_allowed"})
        elif code == 400:
            self._reply(400, {"status": "bad_request"})
        else:
            self._reply(code, {"status": "request_refused"})


def main() -> None:
    parser = argparse.ArgumentParser(description="Run only an inert local liveness probe")
    parser.add_argument("role", choices=ROLES)
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--container", action="store_true")
    arguments = parser.parse_args()
    if not 0 <= arguments.port <= 65535:
        parser.error("port must be in range")
    if arguments.container and not Path("/.dockerenv").is_file():
        parser.error("container mode is only intended for Docker")
    # This marker prevents accidental host invocation; it is not an isolation boundary.
    # The Gateway needs its container interface for the explicitly loopback-published port.
    # Identity and Authority do not accept traffic from the container network in this slice.
    host = "0.0.0.0" if arguments.container and arguments.role == "gateway" else "127.0.0.1"
    with ProbeServer(host, arguments.port, arguments.role) as server:
        print(
            json.dumps({"role": arguments.role, "host": host, "port": server.server_port}),
            flush=True,
        )
        server.serve_forever(poll_interval=0.1)


if __name__ == "__main__":
    main()

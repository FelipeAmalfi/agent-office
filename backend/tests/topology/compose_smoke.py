"""Explicit real-Compose gate for AO033 T6; never targets an existing project."""

from __future__ import annotations

import http.client
import json
import os
import subprocess
import uuid
from pathlib import Path
from tempfile import TemporaryDirectory

COMPOSE = Path(__file__).resolve().parent / "compose.yaml"
ROLES = ("gateway", "identity", "authority")
PROBE = """
import http.client, json, sys
role = sys.argv[1]
for path, status, state in (("/health", 200, "alive"), ("/ready", 503, "not_configured")):
    conn = http.client.HTTPConnection("127.0.0.1", 8080, timeout=2)
    try:
        conn.request("GET", path)
        reply = conn.getresponse()
        assert reply.status == status
        assert json.loads(reply.read()) == {"role": role, "status": state}
    finally:
        conn.close()
"""


class ComposeProject:
    def __init__(self, folder: Path) -> None:
        self.environment = {
            "PATH": os.environ["PATH"],
            "HOME": str(folder),
            "DOCKER_CONFIG": str(folder),
        }
        env_file = folder / "empty.env"
        env_file.touch(mode=0o600)
        self.command = [
            "docker",
            "--host",
            "unix:///var/run/docker.sock",
            "compose",
            "--env-file",
            str(env_file),
            "--project-directory",
            str(COMPOSE.parent),
            "--project-name",
            f"ao033-{uuid.uuid4().hex}",
            "--profile",
            "inert",
            "--file",
            str(COMPOSE),
        ]

    def run(self, description: str, *arguments: str, timeout: int = 30) -> str:
        print(f"AO033 Compose: {description}", flush=True)
        result = subprocess.run(
            [*self.command, *arguments],
            env=self.environment,
            capture_output=True,
            text=True,
            check=False,
            timeout=timeout,
        )
        if result.returncode != 0:
            raise RuntimeError(f"Compose {description} failed with exit {result.returncode}")
        return result.stdout

    def probe(self, role: str) -> None:
        self.run(f"probe {role}", "exec", "-T", role, "python", "-I", "-B", "-c", PROBE, role)

    def assert_running(self, roles: set[str]) -> None:
        actual = self.run("list own running services", "ps", "--status", "running", "--services")
        assert set(actual.splitlines()) == roles

    def probe_gateway_host(self) -> None:
        endpoint = self.run("inspect own gateway mapping", "port", "gateway", "8080").strip()
        address, separator, port = endpoint.rpartition(":")
        valid_port = (
            port.isascii() and port.isdecimal() and len(port) <= 5 and 0 < int(port) <= 65535
        )
        print(
            f"AO033 mapping: empty={not endpoint}, loopback={address == '127.0.0.1'}, "
            f"valid_port={valid_port}",
            flush=True,
        )
        # Compose format may be a JSON array or line-delimited objects. Only the
        # owned gateway's runtime publisher fields are inspected, not all host ports.
        raw = self.run("inspect own runtime publishers", "ps", "--format", "json", "gateway")
        decoded = (
            json.loads(raw)
            if raw.lstrip().startswith("[")
            else [json.loads(line) for line in raw.splitlines() if line.strip()]
        )
        assert isinstance(decoded, list) and len(decoded) == 1
        assert decoded[0]["Service"] == "gateway"
        publishers = decoded[0].get("Publishers") or []
        print(f"AO033 runtime publishers: count={len(publishers)}", flush=True)
        assert separator and address == "127.0.0.1" and valid_port
        assert len(publishers) == 1
        publisher = publishers[0]
        assert publisher["URL"] == "127.0.0.1"
        assert publisher["TargetPort"] == 8080 and publisher["Protocol"] == "tcp"
        assert publisher["PublishedPort"] == int(port)
        for path, status, state in (
            ("/health", 200, "alive"),
            ("/ready", 503, "not_configured"),
        ):
            conn = http.client.HTTPConnection("127.0.0.1", int(port), timeout=3)
            try:
                conn.request("GET", path)
                reply = conn.getresponse()
                assert reply.status == status
                assert json.loads(reply.read()) == {"role": "gateway", "status": state}
            finally:
                conn.close()


def main() -> None:
    # Reject redirects, including empty values, before any Docker command.
    if any(name.startswith(("DOCKER_", "COMPOSE_", "BUILDX_", "BUILDKIT_")) for name in os.environ):
        raise RuntimeError("ambient Docker or Compose configuration is not permitted")
    with TemporaryDirectory(prefix="ao033-compose-") as temporary:
        run_project(ComposeProject(Path(temporary)))


def run_project(project: ComposeProject) -> None:
    startup_attempted = False
    try:
        config = json.loads(project.run("render isolated config", "config", "--format", "json"))
        services = config["services"]
        assert set(services) == set(ROLES)
        assert config["networks"]["inert"]["internal"] is True
        assert set(config["networks"]) == {"edge", "inert"}
        assert set(services["gateway"]["networks"]) == {"edge", "inert"}
        assert services["gateway"]["ports"][0]["host_ip"] == "127.0.0.1"
        for role in ("identity", "authority"):
            assert not services[role].get("ports")
            assert set(services[role]["networks"]) == {"inert"}
        startup_attempted = True
        # --wait checks process liveness via Compose healthchecks, never application readiness.
        project.run(
            "build and start isolated services",
            "up",
            "--detach",
            "--build",
            "--wait",
            "--wait-timeout",
            "60",
            timeout=210,
        )
        project.assert_running(set(ROLES))
        project.probe_gateway_host()
        for role in ROLES:
            project.probe(role)
        project.run("stop only identity", "stop", "--timeout", "5", "identity")
        project.assert_running({"gateway", "authority"})
        project.probe("gateway")
        project.probe("authority")
        project.run(
            "restart identity",
            "up",
            "--detach",
            "--wait",
            "--wait-timeout",
            "30",
            "identity",
            timeout=60,
        )
        project.assert_running(set(ROLES))
        for role in ROLES:
            project.probe(role)
    finally:
        if startup_attempted:
            project.run(
                "remove only assigned project resources",
                "down",
                "--timeout",
                "5",
                "--remove-orphans",
                "--volumes",
                "--rmi",
                "local",
                timeout=45,
            )
    print("PASS: actual Compose process isolation and intentionally false readiness")


if __name__ == "__main__":
    main()

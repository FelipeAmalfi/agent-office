"""AO033 T1–T7: real child-process liveness, not service readiness."""

from __future__ import annotations

import contextlib
import http.client
import importlib
import json
import selectors
import socket
import subprocess
import sys
from collections.abc import Generator
from pathlib import Path

import pytest
import yaml

LAB = Path(__file__).resolve().parents[1] / "topology"
ROLES = ("gateway", "identity", "authority")


def request(port: int, path: str, method: str = "GET") -> tuple[int, object]:
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        connection.request(method, path)
        response = connection.getresponse()
        return response.status, json.loads(response.read())
    finally:
        connection.close()


@contextlib.contextmanager
def role_process(role: str) -> Generator[tuple[subprocess.Popen[str], int]]:
    process = subprocess.Popen(
        [sys.executable, "-I", "-B", str(LAB / "inert_service.py"), role, "--port", "0"],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
    )
    try:
        assert process.stdout is not None
        with selectors.DefaultSelector() as selector:
            selector.register(process.stdout, selectors.EVENT_READ)
            assert selector.select(timeout=5), "service failed to bind within start bound"
        announcement = json.loads(process.stdout.readline())
        assert announcement["role"] == role
        assert announcement["host"] == "127.0.0.1"
        port = announcement["port"]
        assert type(port) is int and 0 < port <= 65535
        yield process, port
    finally:
        stop(process)
        if process.stdout is not None:
            process.stdout.close()


def stop(process: subprocess.Popen[str]) -> None:
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=3)


def assert_inert(role: str, port: int) -> None:
    assert request(port, "/health") == (200, {"role": role, "status": "alive"})
    assert request(port, "/ready") == (
        503,
        {"role": role, "status": "not_configured"},
    )


def test_t1_three_independent_processes_are_alive_but_not_ready() -> None:
    with contextlib.ExitStack() as stack:
        processes = {role: stack.enter_context(role_process(role)) for role in ROLES}
        assert len({process.pid for process, _ in processes.values()}) == 3
        assert len({port for _, port in processes.values()}) == 3
        for role, (_, port) in processes.items():
            assert_inert(role, port)


@pytest.mark.parametrize("path", ["/", "/api/v1/spaces", "/health?extra=1", "/other"])
def test_t2_unknown_path_is_not_a_product_route(path: str) -> None:
    with role_process("gateway") as (_, port):
        assert request(port, path) == (404, {"status": "not_found"})


@pytest.mark.parametrize("method", ["POST", "PUT", "DELETE", "OPTIONS", "PATCH"])
def test_t2_only_get_is_supported(method: str) -> None:
    with role_process("identity") as (_, port):
        assert request(port, "/health", method) == (405, {"status": "method_not_allowed"})


def test_t2_malformed_request_has_no_liveness_payload() -> None:
    with role_process("gateway") as (_, port):
        with socket.create_connection(("127.0.0.1", port), timeout=2) as connection:
            connection.sendall(b"GET /health HTTP/not-a-version\r\n\r\n")
            response = connection.recv(4096)
            assert b"alive" not in response
            assert b"bad_request" in response


@pytest.mark.parametrize(
    "arguments",
    [
        ["unknown", "--port", "0"],
        ["gateway", "--port", "-1"],
        ["authority", "--port", "65536"],
        ["identity", "--port", "bad"],
    ],
)
def test_t2_invalid_start_configuration_never_announces_listener(arguments: list[str]) -> None:
    result = subprocess.run(
        [sys.executable, "-I", "-B", str(LAB / "inert_service.py"), *arguments],
        capture_output=True,
        text=True,
        timeout=5,
        check=False,
    )
    assert result.returncode != 0
    assert result.stdout == ""


@pytest.mark.parametrize("stopped_role", ROLES)
def test_t3_one_role_can_stop_and_restart_without_changing_other_processes(
    stopped_role: str,
) -> None:
    with contextlib.ExitStack() as stack:
        processes = {role: stack.enter_context(role_process(role)) for role in ROLES}
        original, old_port = processes[stopped_role]
        stop(original)
        assert original.poll() is not None
        with pytest.raises(OSError):
            request(old_port, "/health")

        for role, (process, port) in processes.items():
            if role != stopped_role:
                assert process.poll() is None
                assert_inert(role, port)

        with role_process(stopped_role) as (replacement, new_port):
            assert replacement.poll() is None
            assert_inert(stopped_role, new_port)


def test_t4_child_process_cleanup_releases_the_listener() -> None:
    with role_process("authority") as (process, port):
        assert_inert("authority", port)
    assert process.poll() is not None
    with pytest.raises(OSError):
        request(port, "/health")


def test_t5_compose_definition_is_an_explicit_private_inert_profile() -> None:
    compose = yaml.safe_load((LAB / "compose.yaml").read_text())
    services = compose["services"]
    assert set(services) == set(ROLES)
    assert compose["networks"] == {
        "inert": {"internal": True},
        "edge": {
            "driver": "bridge",
            "driver_opts": {"com.docker.network.bridge.host_binding_ipv4": "127.0.0.1"},
        },
    }
    assert services["gateway"]["ports"] == ["127.0.0.1::8080"]

    for role, service in services.items():
        assert service["profiles"] == ["inert"]
        assert service["build"] == {"context": ".", "dockerfile": "Dockerfile"}
        assert service["command"] == [role, "--port", "8080", "--container"]
        assert service["networks"] == (["edge", "inert"] if role == "gateway" else ["inert"])
        assert service["read_only"] is True
        assert service["user"] == "10001:10001"
        assert service["cap_drop"] == ["ALL"]
        assert service["security_opt"] == ["no-new-privileges:true"]
        assert "/health" in " ".join(service["healthcheck"]["test"])
        assert "/ready" not in " ".join(service["healthcheck"]["test"])
        if role != "gateway":
            assert "ports" not in service
        assert not set(service) & {
            "depends_on",
            "privileged",
            "volumes",
            "secrets",
            "network_mode",
            "environment",
            "env_file",
        }

    dockerfile = (LAB / "Dockerfile").read_text()
    assert "FROM python:3.12-slim-bookworm@sha256:" in dockerfile
    assert "USER 10001:10001" in dockerfile
    assert "COPY inert_service.py /opt/ao/inert_service.py" in dockerfile
    assert "RUN " not in dockerfile


def test_t2_container_flag_refused_before_host_bind(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.syspath_prepend(str(LAB))
    module = importlib.import_module("inert_service")
    monkeypatch.setattr(sys, "argv", ["inert_service.py", "gateway", "--container"])
    monkeypatch.setattr(Path, "is_file", lambda self: False)

    def refused_bind(*args: object) -> None:
        pytest.fail("host wildcard bind attempted")

    monkeypatch.setattr(module, "ProbeServer", refused_bind)
    with pytest.raises(SystemExit) as failure:
        module.main()
    assert failure.value.code == 2


@pytest.mark.parametrize(
    "name", ["DOCKER_CONTEXT", "DOCKER_HOST", "COMPOSE_FILE", "BUILDX_BUILDER", "BUILDKIT_HOST"]
)
def test_t5_ambient_redirect_rejected_before_docker(
    monkeypatch: pytest.MonkeyPatch, name: str
) -> None:
    monkeypatch.syspath_prepend(str(LAB))
    module = importlib.import_module("compose_smoke")
    monkeypatch.setenv(name, "")

    def refused_command(*args: object, **kwargs: object) -> None:
        pytest.fail("Docker command attempted with ambient configuration")

    monkeypatch.setattr(module.ComposeProject, "run", refused_command)
    with pytest.raises(RuntimeError, match="ambient Docker"):
        module.main()


def test_t2_container_flag_refused_by_actual_host_cli() -> None:
    if Path("/.dockerenv").is_file():
        pytest.skip("host-only invocation; container runtime is covered in Compose CI")
    result = subprocess.run(
        [sys.executable, "-I", "-B", str(LAB / "inert_service.py"), "gateway", "--container"],
        capture_output=True,
        text=True,
        timeout=5,
        check=False,
    )
    assert result.returncode == 2
    assert result.stdout == ""


def test_t5_docker_command_is_pinned_to_local_engine(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.syspath_prepend(str(LAB))
    module = importlib.import_module("compose_smoke")
    project = module.ComposeProject(tmp_path)

    def verify(command: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
        assert command[:4] == ["docker", "--host", "unix:///var/run/docker.sock", "compose"]
        assert "--env-file" in command
        assert Path(command[command.index("--env-file") + 1]).read_text() == ""
        env = kwargs["env"]
        assert isinstance(env, dict)
        assert set(env) == {"PATH", "HOME", "DOCKER_CONFIG"}
        assert env["HOME"] == env["DOCKER_CONFIG"] == str(tmp_path)
        return subprocess.CompletedProcess(command, 0, stdout="ok")

    monkeypatch.setattr(subprocess, "run", verify)
    assert project.run("stub only", "config") == "ok"

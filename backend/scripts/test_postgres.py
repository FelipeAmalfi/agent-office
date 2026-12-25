"""Run real PostgreSQL/TLS tests using an isolated loopback container."""

import os
import re
import secrets
import subprocess
import sys
import time
from datetime import UTC, datetime, timedelta
from ipaddress import IPv4Address
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

import psycopg
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID

IMAGE = "postgres@sha256:c971265bf9c7e0a53d124a8d1d08ec8ced4d51476eba8ae119301a925f8b83f5"
_START = """
install -o postgres -g postgres -m 0600 /ao-tls/server.key /tmp/ao-server.key
install -o postgres -g postgres -m 0644 /ao-tls/server.crt /tmp/ao-server.crt
exec /usr/local/bin/docker-entrypoint.sh postgres -c ssl=on \
 -c ssl_cert_file=/tmp/ao-server.crt -c ssl_key_file=/tmp/ao-server.key
"""


def generate_tls(folder: Path) -> Path:
    """Ephemeral test-only CA and leaf with a loopback IP SAN."""
    ca_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    leaf_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Disposable fixture CA")])
    now = datetime.now(UTC)
    builder = (
        x509.CertificateBuilder()
        .issuer_name(name)
        .not_valid_before(now - timedelta(minutes=1))
        .not_valid_after(now + timedelta(hours=1))
    )
    ca = (
        builder.subject_name(name)
        .public_key(ca_key.public_key())
        .serial_number(x509.random_serial_number())
        .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
        .sign(ca_key, hashes.SHA256())
    )
    leaf = (
        builder.subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "127.0.0.1")]))
        .public_key(leaf_key.public_key())
        .serial_number(x509.random_serial_number())
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(
            x509.SubjectAlternativeName([x509.IPAddress(IPv4Address("127.0.0.1"))]), critical=False
        )
        .sign(ca_key, hashes.SHA256())
    )
    ca_file = folder / "ca.crt"
    ca_file.write_bytes(ca.public_bytes(serialization.Encoding.PEM))
    (folder / "server.crt").write_bytes(leaf.public_bytes(serialization.Encoding.PEM))
    fd = os.open(folder / "server.key", os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as handle:
        # Parent directory is private; file is never committed or sent to remote Docker.
        handle.write(
            leaf_key.private_bytes(
                serialization.Encoding.PEM,
                serialization.PrivateFormat.PKCS8,
                serialization.NoEncryption(),
            )
        )
    return ca_file


def docker(*args: str, env: dict[str, str]) -> str:
    result = subprocess.run(
        ["docker", "--host", "unix:///var/run/docker.sock", *args],
        env=env,
        capture_output=True,
        timeout=150,
        check=False,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError("Disposable PostgreSQL container command failed")
    return result.stdout.strip()


def run_fixture(folder: Path, *, browser: bool = False) -> int:
    name = f"ao-postgres-test-{uuid4().hex}"
    admin_secret = secrets.token_urlsafe(32)
    reader_secret = secrets.token_urlsafe(32)
    tls = folder / "tls"
    tls.mkdir(mode=0o700)
    ca_file = generate_tls(tls)
    docker_env = {"PATH": os.environ["PATH"], "HOME": str(folder), "DOCKER_CONFIG": str(folder)}
    env = {
        **docker_env,
        "POSTGRES_PASSWORD": admin_secret,
        "POSTGRES_USER": "ao_test_admin",
        "POSTGRES_DB": "ao_disposable",
        "POSTGRES_HOST_AUTH_METHOD": "scram-sha-256",
    }
    result = 1
    try:
        docker("pull", IMAGE, env=docker_env)
        if (
            docker(
                "image", "inspect", "--format", "{{.Os}}/{{.Architecture}}", IMAGE, env=docker_env
            )
            != "linux/amd64"
        ):
            raise RuntimeError("Unexpected PostgreSQL image platform")
        docker(
            "run",
            "--detach",
            "--rm",
            "--name",
            name,
            "--publish",
            "127.0.0.1::5432",
            "--mount",
            f"type=bind,source={tls},target=/ao-tls,readonly",
            "--env",
            "POSTGRES_PASSWORD",
            "--env",
            "POSTGRES_USER",
            "--env",
            "POSTGRES_DB",
            "--env",
            "POSTGRES_HOST_AUTH_METHOD",
            "--entrypoint",
            "/bin/bash",
            IMAGE,
            "-euc",
            _START,
            env=env,
        )
        match = re.fullmatch(
            r"127\.0\.0\.1:(\d{1,5})", docker("port", name, "5432/tcp", env=docker_env)
        )
        if match is None:
            raise RuntimeError("Unexpected PostgreSQL port binding")
        port = int(match.group(1))
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            try:
                with psycopg.connect(
                    host="127.0.0.1",
                    port=port,
                    user="ao_test_admin",
                    dbname="ao_disposable",
                    password=admin_secret,
                    connect_timeout=2,
                    sslmode="verify-full",
                    sslrootcert=str(ca_file),
                    gssencmode="disable",
                    sslcertmode="disable",
                    require_auth="scram-sha-256",
                    passfile="/dev/null",
                ) as connection:
                    if connection.info.server_version // 10000 != 17:
                        raise RuntimeError("Unexpected PostgreSQL major version")
                    if connection.execute(
                        "SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()"
                    ).fetchone() != (True,):
                        raise RuntimeError("TLS not active")
                    print(
                        f"PostgreSQL server {connection.info.server_version}; "
                        f"libpq {psycopg.pq.version()}; TLS verified"
                    )
                break
            except psycopg.OperationalError:
                time.sleep(0.5)
        else:
            raise RuntimeError("Disposable PostgreSQL TLS readiness timed out")
        child_env = {
            **os.environ,
            "AO_PG_TEST_PORT": str(port),
            "AO_PG_ADMIN_SECRET": admin_secret,
            "AO_PG_READER_SECRET": reader_secret,
            "AO_PG_CA_FILE": str(ca_file),
            "AO_PG_REQUIRED": "1",
        }
        result = subprocess.run(
            [
                sys.executable,
                "-m",
                "pytest",
                "-m",
                "browser" if browser else "postgres and not browser",
            ],
            env=child_env,
            timeout=240 if browser else 120,
            check=False,
        ).returncode
    except (OSError, RuntimeError, subprocess.TimeoutExpired, psycopg.Error):
        print("FAIL: disposable PostgreSQL TLS test environment unavailable", file=sys.stderr)
    finally:
        try:
            if docker(
                "ps", "-a", "--filter", f"name=^{name}$", "--format", "{{.Names}}", env=docker_env
            ):
                docker("rm", "--force", "--volumes", name, env=docker_env)
        except (OSError, RuntimeError, subprocess.TimeoutExpired):
            print("Disposable container cleanup could not be confirmed", file=sys.stderr)
            result = 1
    return result


def main() -> int:
    # Refuse ambient redirects/credentials instead of mutating environment.
    if any(key.startswith(("PG", "DOCKER_")) for key in os.environ):
        print("FAIL: ambient database or Docker configuration forbidden", file=sys.stderr)
        return 1
    if sys.argv[1:] not in ([], ["--browser"]):
        print("Usage: test_postgres.py [--browser]", file=sys.stderr)
        return 1
    with TemporaryDirectory(prefix="ao-pg-tls-") as folder:
        return run_fixture(Path(folder), browser=sys.argv[1:] == ["--browser"])


if __name__ == "__main__":
    raise SystemExit(main())

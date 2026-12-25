"""Run the real PostgreSQL suite on an isolated, disposable loopback container."""

import os
import re
import secrets
import subprocess
import sys
import time
from uuid import uuid4

import psycopg

# Official Docker Library postgres:17-bookworm linux/amd64 image manifest.
IMAGE = "postgres@sha256:c971265bf9c7e0a53d124a8d1d08ec8ced4d51476eba8ae119301a925f8b83f5"


def docker(*args: str, env: dict[str, str] | None = None) -> str:
    result = subprocess.run(
        ["docker", *args], env=env, capture_output=True, timeout=150, check=False, text=True
    )
    if result.returncode != 0:
        raise RuntimeError("Disposable PostgreSQL container command failed")
    return result.stdout.strip()


def main() -> int:
    name = f"ao-postgres-test-{uuid4().hex}"
    admin_secret = secrets.token_urlsafe(32)
    reader_secret = secrets.token_urlsafe(32)
    env = {
        **os.environ,
        "POSTGRES_PASSWORD": admin_secret,
        "POSTGRES_USER": "ao_test_admin",
        "POSTGRES_DB": "ao_disposable",
    }
    result = 1
    try:
        docker("pull", IMAGE)
        if (
            docker("image", "inspect", "--format", "{{.Os}}/{{.Architecture}}", IMAGE)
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
            "--env",
            "POSTGRES_PASSWORD",
            "--env",
            "POSTGRES_USER",
            "--env",
            "POSTGRES_DB",
            IMAGE,
            env=env,
        )
        match = re.fullmatch(r"127\.0\.0\.1:(\d{1,5})", docker("port", name, "5432/tcp"))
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
                ) as connection:
                    if connection.info.server_version // 10000 != 17:
                        raise RuntimeError("Unexpected PostgreSQL major version")
                    print(
                        f"PostgreSQL server {connection.info.server_version}; "
                        f"libpq {psycopg.pq.version()}"
                    )
                break
            except psycopg.OperationalError:
                time.sleep(0.5)
        else:
            raise RuntimeError("Disposable PostgreSQL readiness timed out")
        child_env = {
            **os.environ,
            "AO_PG_TEST_PORT": str(port),
            "AO_PG_ADMIN_SECRET": admin_secret,
            "AO_PG_READER_SECRET": reader_secret,
            "AO_PG_REQUIRED": "1",
        }
        result = subprocess.run(
            [sys.executable, "-m", "pytest", "-m", "postgres"],
            env=child_env,
            timeout=120,
            check=False,
        ).returncode
    except (OSError, RuntimeError, subprocess.TimeoutExpired, psycopg.Error):
        print("FAIL: disposable PostgreSQL test environment unavailable", file=sys.stderr)
    finally:
        try:
            # A unique name ensures cleanup touches only this fixture.
            if docker("ps", "-a", "--filter", f"name=^{name}$", "--format", "{{.Names}}"):
                docker("rm", "--force", "--volumes", name)
        except (OSError, RuntimeError, subprocess.TimeoutExpired):
            # --rm also removes the container/anonymous volume at exit. The CI
            # runner is ephemeral; never print raw docker diagnostics.
            print("Disposable container cleanup could not be confirmed", file=sys.stderr)
            result = 1
    return result


if __name__ == "__main__":
    raise SystemExit(main())

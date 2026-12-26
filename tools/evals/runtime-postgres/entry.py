"""Refuse runtime outside the disposable, loopback-only environment."""
import json
import ipaddress
import os
import stat
import sys
from pathlib import Path

FLAGS = {
    "LANGGRAPH_STRICT_MSGPACK": "true", "LANGCHAIN_TRACING_V2": "false",
    "LANGSMITH_TRACING": "false", "LANGCHAIN_TRACING": "false",
    "OTEL_SDK_DISABLED": "true", "PYTHONNOUSERSITE": "1",
    "PYTHONDONTWRITEBYTECODE": "1", "DO_NOT_TRACK": "1",
}
ALLOWED = {*FLAGS, "PATH", "HOME", "LANG"}


def isolated(*, require_empty_home):
    if os.getuid() == 0 or set(os.environ) != ALLOWED or any(os.getenv(k) != v for k,v in FLAGS.items()):
        print("STOP entry: environment",flush=True)
        return False
    home = Path(os.environ.get("HOME", ""))
    if (not home.is_absolute() or home.resolve(strict=True)!=home or home.is_symlink() or not home.is_dir() or home.stat().st_uid != os.getuid()
            or stat.S_IMODE(home.stat().st_mode) != 0o700):
        print("STOP entry: home",flush=True)
        return False
    if require_empty_home and any(home.iterdir()):
        print("STOP entry: home",flush=True)
        return False
    if {p.name for p in Path("/sys/class/net").iterdir()} != {"lo"}:
        print("STOP entry: namespace",flush=True)
        return False
    # IPv4 routes (if any) must be loopback interface; IPv6 table also must have only lo.
    routes = Path("/proc/net/route").read_text().splitlines()[1:]
    if any(line.split()[0] != "lo" for line in routes if line.strip()):
        print("STOP entry: namespace",flush=True)
        return False
    if Path("/proc/net/ipv6_route").exists():
        if any(line.split()[-1] != "lo" for line in Path("/proc/net/ipv6_route").read_text().splitlines() if line.strip()):
            print("STOP entry: namespace",flush=True)
            return False
    # Verify every local IPv4 address recorded by the kernel is loopback.
    fib=Path("/proc/net/fib_trie").read_text().splitlines()
    for index,line in enumerate(fib):
        if "host LOCAL" in line and index:
            address=fib[index-1].split()[-1]
            if not ipaddress.IPv4Address(address).is_loopback:
                print("STOP entry: namespace",flush=True)
                return False
    for line in Path("/proc/net/if_inet6").read_text().splitlines() if Path("/proc/net/if_inet6").exists() else []:
        if line.split()[-1] != "lo" or line.split()[0] != "00000000000000000000000000000001":
            print("STOP entry: namespace",flush=True)
            return False
    if Path("/var/run/docker.sock").exists():
        print("STOP entry: namespace",flush=True)
        return False
    return True


def main():
    if not __debug__ or len(sys.argv)!=2:
        print("STOP entry: invocation",flush=True)
        raise SystemExit("Lab isolation refused")
    if not isolated(require_empty_home=sys.argv[1]!="worker"):
        raise SystemExit("Lab isolation refused")
    if sys.argv[1]!="worker":
        print("STAGE entry isolation accepted",flush=True)
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    mode = sys.argv[1]
    data = json.loads(sys.stdin.read(16_384))
    sys.stdin.close()
    from lab import Denied, setup, worker
    if mode!="worker":
        print("STAGE entry imports complete",flush=True)
    if mode == "setup":
        setup(data)
    elif mode == "acceptance":
        from acceptance import run
        run(data["controller"], data["runtime"])
    elif mode == "worker":
        try:
            result = worker(data)
        except Denied:
            result = "denied"
        except Exception:
            result = "error"
        print(json.dumps({"kind":result,"pid":os.getpid()}), flush=True)
    else:
        raise SystemExit("Unknown lab operation")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        categories={
            "OperationalError":"operational","InsufficientPrivilege":"privilege",
            "SyntaxError":"syntax","InvalidSchemaName":"schema","UndefinedTable":"schema",
            "TypeError":"type","Denied":"denied","AssertionError":"assertion",
            "ImportError":"import","ModuleNotFoundError":"import",
        }
        print("STOP entry: "+categories.get(type(exc).__name__,"unexpected"),flush=True)
        raise SystemExit("Lab acceptance or setup failed (no raw cause emitted)")

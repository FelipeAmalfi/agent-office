"""Disposable runner harness; no host network during execution, no deployment."""
import json
import math
import statistics
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PG = "postgres@sha256:c971265bf9c7e0a53d124a8d1d08ec8ced4d51476eba8ae119301a925f8b83f5"
PY = "python@sha256:389e902ef17f72e4f0675962b09a07e584f26fab3d15f927926cade9dfcfa6c4"
FLAGS = {
    "LANGGRAPH_STRICT_MSGPACK":"true", "LANGCHAIN_TRACING_V2":"false",
    "LANGSMITH_TRACING":"false", "LANGCHAIN_TRACING":"false", "OTEL_SDK_DISABLED":"true",
    "PYTHONNOUSERSITE":"1", "PYTHONDONTWRITEBYTECODE":"1", "DO_NOT_TRACK":"1",
}
START = """
install -o postgres -g postgres -m 0600 /lab-tls/server.key /tmp/ao-server.key
install -o postgres -g postgres -m 0644 /lab-tls/server.crt /tmp/ao-server.crt
exec /usr/local/bin/docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/tmp/ao-server.crt -c ssl_key_file=/tmp/ao-server.key -c listen_addresses=127.0.0.1
"""
INSTALL = """
set -eu
umask 077
mkdir -m 700 /tmp/ao-home
printf '%s\n' 'STAGE private home created'
if ! python -m venv /tmp/ao-venv >/tmp/ao-venv.log 2>&1; then
    printf '%s\n' 'STOP offline venv creation'; exit 1
fi
printf '%s\n' 'STAGE offline venv created'
if ! /tmp/ao-venv/bin/python -m pip --isolated --no-cache-dir --disable-pip-version-check install --no-index --find-links=/wheels --only-binary=:all: --require-hashes -r /lab/requirements.lock.txt >/tmp/ao-install.log 2>&1; then
    printf '%s\n' 'STOP offline wheel installation'; exit 1
fi
printf '%s\n' 'STAGE offline install complete'
if ! /tmp/ao-venv/bin/python -m pip --isolated check >/tmp/ao-check.log 2>&1; then
    printf '%s\n' 'STOP offline dependency check'; exit 1
fi
printf '%s\n' 'STAGE offline dependency check complete'
exec env -i PATH=/tmp/ao-venv/bin:/usr/local/bin:/usr/bin:/bin HOME=/tmp/ao-home LANG=C.UTF-8 LANGGRAPH_STRICT_MSGPACK=true LANGCHAIN_TRACING_V2=false LANGSMITH_TRACING=false LANGCHAIN_TRACING=false OTEL_SDK_DISABLED=true PYTHONNOUSERSITE=1 PYTHONDONTWRITEBYTECODE=1 DO_NOT_TRACK=1 /tmp/ao-venv/bin/python -I -B /lab/entry.py "$@"
"""


def command(args, env, *, data=None, timeout=90, checked=True):
    response = subprocess.run(args, env=env, input=data, capture_output=True, text=True, timeout=timeout, check=False)
    if checked and response.returncode:
        raise RuntimeError("Disposable fixture operation failed")
    return response


def docker(env, *args, **kwargs):
    return command(["docker","--host","unix:///var/run/docker.sock",*args], env, **kwargs)


def tls_files(folder, env):
    folder.mkdir(mode=0o700)
    def openssl(*args):
        command(["openssl",*args], env, timeout=20)
    ext = folder / "server.ext"
    ext.write_text("subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n")
    for name in ("ca","wrong"):
        openssl("req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj",f"/CN=Disposable Lab {name}",
            "-keyout",str(folder/f"{name}.key"),"-out",str(folder/f"{name}.crt"))
    openssl("req","-new","-newkey","rsa:2048","-nodes","-subj","/CN=127.0.0.1",
            "-keyout",str(folder/"server.key"),"-out",str(folder/"server.csr"))
    openssl("x509","-req","-days","1","-in",str(folder/"server.csr"),"-CA",str(folder/"ca.crt"),
            "-CAkey",str(folder/"ca.key"),"-CAcreateserial","-extfile",str(ext),"-out",str(folder/"server.crt"))
    for key in folder.glob("*.key"):
        key.chmod(0o600)
    certs = folder.parent / "public-certs"
    certs.mkdir(mode=0o700)
    for name in ("ca","wrong"):
        (certs/f"{name}.crt").write_bytes((folder/f"{name}.crt").read_bytes())
    return certs


DIAGNOSTICS={
    "STAGE private home created","STAGE offline venv created","STAGE offline install complete",
    "STAGE offline dependency check complete","STOP offline venv creation","STOP offline wheel installation",
    "STOP offline dependency check","STOP entry: invocation","STOP entry: environment","STOP entry: home",
    "STOP entry: namespace","STOP entry: unexpected","STAGE entry isolation accepted",
    "STAGE entry imports complete","STAGE setup connect start","STAGE setup TLS connected",
    "STAGE setup roles created","STAGE setup schemas created","STAGE setup checkpoint migration complete",
    "STAGE setup fixture tables created","STAGE setup grants complete",
    "STOP entry: operational","STOP entry: privilege","STOP entry: syntax","STOP entry: schema",
    "STOP entry: type","STOP entry: denied","STOP entry: assertion","STOP entry: import",
    "STAGE setup TCP reachable","STAGE setup HBA SCRAM verified",
    "STOP connect: options","STOP connect: tcp","STOP connect: ca","STOP connect: auth",
    "STOP connect: password","STOP connect: timeout","STOP connect: hba","STOP connect: other",
}


SETUP_MARKERS={"PASS isolated setup/migration owner and fixture roles"}
SETUP_REQUIRED_STAGES={
    "STAGE setup TLS connected","STAGE setup HBA SCRAM verified",
    "STAGE setup checkpoint migration complete",
}
ACCEPTANCE_MARKERS={
    "PASS L1/L2/L4: scoped checkpoint, owned crash, new process, 2 attempts/1 logical effect",
    "PASS L3: before node checkpoint and lost response after durable completion",
    "PASS L5: explicit approval, fenced revocation, cancel, budget, deadline",
    "PASS L6: runtime role/verified TLS/negative connection checks",
}


def validated_metrics(value):
    def num(x):
        if type(x) not in (int,float) or not math.isfinite(x) or x<0:
            raise ValueError("Unexpected metric")
        return x
    if set(value)!={"warm","cold_first_pause_ms","cold_recovery_ms","rss_kib","database_bytes","configured_model_calls","external_effects"}:
        raise ValueError("Unexpected metrics keys")
    result={k:num(v) for k,v in value.items() if k!="warm"}
    for field in ("configured_model_calls","external_effects"):
        if type(result[field]) is not int or result[field]!=0:
            raise ValueError("Expected zero configured calls/effects")
    for field in ("cold_first_pause_ms","cold_recovery_ms","rss_kib","database_bytes"):
        if result[field]<=0:
            raise ValueError("Expected positive measured value")
    if set(value["warm"])!={"baseline","langgraph"}:
        raise ValueError("Wrong engines")
    result["warm"]={}
    for name,row in value["warm"].items():
        if set(row)!={"ms","median_ms","range_ms"} or len(row["ms"])!=3 or len(row["range_ms"])!=2:
            raise ValueError("Wrong sample count")
        times=[num(x) for x in row["ms"]]
        median=num(row["median_ms"])
        span=[num(x) for x in row["range_ms"]]
        if any(t<=0 for t in times) or median!=statistics.median(times) or span!=[min(times),max(times)]:
            raise ValueError("Inconsistent samples")
        result["warm"][name]={"ms":times,"median_ms":median,"range_ms":span}
    return result


def unique_object(pairs):
    result={}
    for key,value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON key")
        result[key]=value
    return result


def clean_output(output, mode):
    if mode not in {"setup","acceptance"}:
        return False
    expected=SETUP_MARKERS if mode=="setup" else ACCEPTANCE_MARKERS
    all_markers=SETUP_MARKERS|ACCEPTANCE_MARKERS
    observed=set()
    setup_stages=set()
    metrics=None
    invalid=False
    for line in output.splitlines():
        if line in DIAGNOSTICS:
            if line.startswith("STOP "):
                invalid=True
            if line in SETUP_REQUIRED_STAGES:
                if mode!="setup" or line in setup_stages:
                    invalid=True
                setup_stages.add(line)
            print(line,flush=True)
        elif line.startswith("LIBPQ_VERSION "):
            value=line.removeprefix("LIBPQ_VERSION ")
            if value.isascii() and value.isdecimal() and 170000<=int(value)<=999999:
                print("LIBPQ_VERSION "+str(int(value)),flush=True)
        elif line in all_markers:
            if line not in expected or line in observed:
                invalid=True
                continue
            observed.add(line)
            print(line,flush=True)
        elif line.startswith(("PASS ","STOP ")):
            # Unknown proof/stop claims invalidate the phase without printing raw text.
            invalid=True
        elif line.startswith("{"):
            if mode!="acceptance" or metrics is not None:
                invalid=True
                continue
            try:
                value=json.loads(line,object_pairs_hook=unique_object)
                if not isinstance(value,dict):
                    raise ValueError("Expected metrics object")
                metrics=validated_metrics(value)
            except (ValueError,TypeError,KeyError,OverflowError):
                invalid=True
    complete=(not invalid and observed==expected
              and (mode!="setup" or setup_stages==SETUP_REQUIRED_STAGES)
              and (mode=="setup" or metrics is not None))
    if complete and metrics is not None:
        print(json.dumps(metrics,allow_nan=False),flush=True)
    return complete


def main():
    if not __debug__ or os.getuid() == 0 or not shutil.which("docker") or not shutil.which("openssl"):
        raise SystemExit("Nonroot lab runner with Docker and openssl required")
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix="ao113-") as tmp:
        folder=Path(tmp)
        env={"PATH":os.environ["PATH"],"HOME":tmp,"DOCKER_CONFIG":tmp,"LANG":"C.UTF-8"}
        # Metadata and download occur before any isolated runtime installation.
        # Preparation uses host system public TLS trust; no git/host credentials.
        audit = command([sys.executable,"-I","-B",str(ROOT/"audit.py"),"--wheelhouse",str(folder/"wheels")],env,timeout=240)
        print("PASS fresh exact dependency audit and verified wheel download",flush=True)
        _ = audit
        certs=tls_files(folder/"tls",env)
        payload={name:{"user":"lab_"+name,"password":secrets.token_urlsafe(32)} for name in ("admin","controller","worker")}
        secret=folder/"admin"
        secret.write_text(payload["admin"]["password"])
        secret.chmod(0o600)
        owner=secrets.token_hex(10)
        pg_name="ao113-pg-"+owner
        runtime_names=[]
        try:
            for image in (PG,PY):
                docker(env,"pull","--platform","linux/amd64",image,timeout=150)
                assert docker(env,"image","inspect","--format","{{.Os}}/{{.Architecture}}",image).stdout.strip()=="linux/amd64"
            docker(env,"run","--detach","--rm","--name",pg_name,"--label","ao113-owner="+owner,
                "--platform","linux/amd64","--network","none","--memory","768m","--pids-limit","120",
                "--mount",f"type=bind,source={folder/'tls'},target=/lab-tls,readonly",
                "--mount",f"type=bind,source={secret},target=/run/ao-admin,readonly",
                "--env","POSTGRES_PASSWORD_FILE=/run/ao-admin","--env","POSTGRES_USER=lab_admin",
                "--env","POSTGRES_DB=ao_lab","--env","POSTGRES_HOST_AUTH_METHOD=scram-sha-256",
                "--env","POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 --auth-local=scram-sha-256",
                PG,"sh","-c",START)
            pg_id=docker(env,"inspect","--format","{{.Id}}",pg_name).stdout.strip()
            assert len(pg_id)==64 and all(c in "0123456789abcdef" for c in pg_id)
            assert docker(env,"inspect","--format","{{.HostConfig.NetworkMode}}",pg_name).stdout.strip()=="none"
            assert docker(env,"inspect","--format","{{json .HostConfig.PortBindings}}",pg_name).stdout.strip() in ("{}","null")
            deadline=time.monotonic()+45
            while True:
                ready=docker(env,"exec",pg_name,"pg_isready","-h","127.0.0.1","-p","5432","-U","lab_admin","-d","ao_lab",checked=False,timeout=5)
                if ready.returncode==0:
                    break
                if time.monotonic()>=deadline:
                    raise RuntimeError("Disposable database did not become ready")
                time.sleep(0.25)
            for mode, data in (
                ("setup",payload),
                ("acceptance",{"controller":payload["controller"],"runtime":payload["worker"]}),
            ):
                name="ao113-"+mode+"-"+owner
                runtime_names.append(name)
                # Container creation is separate from start so the actual network and no port
                # bindings can be inspected before any candidate package executes.
                docker(env,"create","--name",name,"--label","ao113-owner="+owner,"--interactive",
                    "--network","container:"+pg_name,"--platform","linux/amd64",
                    "--user",f"{os.getuid()}:{os.getgid()}","--read-only","--cap-drop","ALL",
                    "--security-opt","no-new-privileges","--memory","1g","--cpus","2","--pids-limit","128",
                    "--tmpfs","/tmp:rw,exec,nosuid,nodev,size=512m,mode=1777",
                    "--mount",f"type=bind,source={ROOT},target=/lab,readonly",
                    "--mount",f"type=bind,source={folder/'wheels'},target=/wheels,readonly",
                    "--mount",f"type=bind,source={certs},target=/lab-certs,readonly",
                    PY,"sh","-c",INSTALL,"ao113-entry",mode)
                assert docker(env,"inspect","--format","{{.HostConfig.NetworkMode}}",name).stdout.strip() in {"container:"+pg_id,"container:"+pg_name}
                assert docker(env,"inspect","--format","{{json .HostConfig.PortBindings}}",name).stdout.strip() in ("{}","null")
                result=docker(env,"start","--attach","--interactive",name,data=json.dumps(data),timeout=240,checked=False)
                complete=clean_output(result.stdout,mode)
                if result.returncode or not complete:
                    print("STOP: disposable "+mode+" did not complete acceptance markers",flush=True)
                    raise RuntimeError("Lab stage failed")
            print("PASS disposable PG TLS runtime proof completed",flush=True)
        finally:
            cleanup_failed=False
            for name in [*reversed(runtime_names),pg_name]:
                try:
                    current=docker(env,"inspect","--format",'{{index .Config.Labels "ao113-owner"}}',name,checked=False,timeout=10)
                    if current.returncode==0 and current.stdout.strip()==owner:
                        docker(env,"rm","-f",name,timeout=15)
                except Exception:
                    cleanup_failed=True
            remaining=docker(env,"ps","-aq","--filter","label=ao113-owner="+owner,checked=False,timeout=10)
            if cleanup_failed or remaining.returncode or remaining.stdout.strip():
                raise RuntimeError("Owned container cleanup not verified")
    print("PASS owned fixture cleanup",flush=True)


if __name__=="__main__":
    try:
        main()
    except Exception:
        raise SystemExit("Disposable runtime lab failed; no raw credential or error output")

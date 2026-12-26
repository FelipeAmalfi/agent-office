"""Disposable laboratory only. Trusted fixture, never product authorization."""
import hashlib
import json
import os
import socket
from pathlib import Path
import time
from contextlib import contextmanager
from dataclasses import dataclass
from typing import TypedDict

import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from langgraph.checkpoint.postgres import PostgresSaver
from langgraph.checkpoint.serde.jsonplus import JsonPlusSerializer
from langgraph.graph import START, END, StateGraph
from langgraph.types import Command, interrupt


class Denied(Exception):
    pass


@dataclass(frozen=True)
class Scope:
    principal: str
    space: str
    run: str
    version: int

    def as_list(self):
        return [self.principal, self.space, self.run, self.version]

    @property
    def key(self):
        if any(type(x) is not str or not x or len(x) > 80 for x in self.as_list()[:3]) or type(self.version) is not int or self.version != 1:
            raise Denied()
        data = json.dumps(["ao113-v1", *self.as_list()], separators=(",", ":"), ensure_ascii=True)
        return hashlib.sha256(data.encode()).hexdigest()


class State(TypedDict, total=False):
    research: str
    approval: str
    synthesis: str


def connect(secret, *, bad_host=False, bad_ca=False):
    # Only trusted disposable local credentials; no DSN, arbitrary host or libpq fallback.
    if not isinstance(secret, dict) or set(secret) != {"user", "password"}:
        raise Denied()
    if secret["user"] not in {"lab_admin", "lab_worker", "lab_controller"} or not isinstance(secret["password"], str):
        raise Denied()
    if psycopg.pq.version() < 170000 or any(k.startswith("PG") for k in os.environ):
        raise Denied()
    kwargs = {
        "host": "localhost" if bad_host else "127.0.0.1", "port": 5432,
        "dbname": "ao_lab", "user": secret["user"], "password": secret["password"],
        "sslmode": "verify-full", "sslrootcert": "/lab-certs/wrong.crt" if bad_ca else "/lab-certs/ca.crt",
        "gssencmode": "disable", "require_auth": "scram-sha-256", "sslcertmode": "disable",
        "passfile": "/dev/null", "connect_timeout": 5, "options": "-c search_path=lab_checkpoint,pg_catalog -c statement_timeout=5000 -c lock_timeout=3000",
        "autocommit": True, "prepare_threshold": 0, "row_factory": dict_row,
    }
    if bad_host:
        kwargs["hostaddr"] = "127.0.0.1"  # Negative TLS hostname test, no DNS.
    try:
        psycopg.conninfo.make_conninfo(**{k:v for k,v in kwargs.items() if k not in {"autocommit","prepare_threshold","row_factory"}})
    except psycopg.Error:
        if secret["user"]=="lab_admin":
            print("STOP connect: options",flush=True)
        raise
    try:
        return psycopg.connect(**kwargs)
    except psycopg.Error as exc:
        if secret["user"]=="lab_admin":
            detail=str(exc).lower()
            category="other"
            for code, indicators in (
                ("options",("invalid connection option","invalid value for connection option","unsupported connection option")),
                ("password",("password authentication failed","no password supplied")),
                ("auth",("authentication method","server did not complete authentication","authentication required","require_auth","server did not use authentication","expected scram")),
                ("hba",("no pg_hba.conf entry",)),
                ("ca",("certificate verify failed","root certificate file","certificate does not match","hostname mismatch","certificate validation")),
                ("tcp",("connection refused","network is unreachable","could not connect to server")),
                ("timeout",("timeout expired","connection timeout")),
            ):
                if any(item in detail for item in indicators):
                    category=code
                    break
            print("STOP connect: "+category,flush=True)
        raise


class StrictSerializer(JsonPlusSerializer):
    """Only new typed msgpack checkpoint data and primitive transport bytes."""
    def loads_typed(self, data):
        if data[0] not in {"null", "bytes", "bytearray", "msgpack"}:
            raise Denied()
        return super().loads_typed(data)


def serializer():
    serde=StrictSerializer(pickle_fallback=False, allowed_json_modules=None, allowed_msgpack_modules=None)
    # Check exact reviewed serializer state. Legacy JSON and pickle are denied before decoding.
    assert not serde.pickle_fallback and serde._allowed_msgpack_modules is not True and serde._allowed_json_modules is not True
    for kind in ("json","pickle"):
        try:
            serde.loads_typed((kind,b"{}"))
        except Denied:
            pass
        else:
            raise AssertionError("Legacy decoder accepted")
    return serde


def saver(conn):
    return PostgresSaver(conn, serde=serializer())


def setup(config):
    print("STAGE setup connect start",flush=True)
    print("LIBPQ_VERSION "+str(psycopg.pq.version()),flush=True)
    if not Path("/lab-certs/ca.crt").is_file() or not os.access("/lab-certs/ca.crt",os.R_OK):
        print("STOP connect: ca",flush=True)
        raise Denied()
    try:
        with socket.create_connection(("127.0.0.1",5432),timeout=3):
            pass
    except OSError:
        print("STOP connect: tcp",flush=True)
        raise Denied()
    print("STAGE setup TCP reachable",flush=True)
    with connect(config["admin"]) as conn:
        assert conn.execute("SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()").fetchone()["ssl"]
        print("STAGE setup TLS connected",flush=True)
        rules=conn.execute("SELECT type,auth_method,error FROM pg_hba_file_rules").fetchall()
        assert rules and all(row["error"] is None and row["auth_method"]=="scram-sha-256" for row in rules)
        assert any(row["type"]=="host" for row in rules)
        print("STAGE setup HBA SCRAM verified",flush=True)
        conn.execute("CREATE ROLE lab_migration NOLOGIN NOSUPERUSER")
        for role in ("worker", "controller"):
            secret = config[role]
            expected = "lab_" + role
            if secret["user"] != expected:
                raise Denied()
            conn.execute(sql.SQL("CREATE ROLE {} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD {}").format(
                sql.Identifier(expected), sql.Literal(secret["password"])))
        print("STAGE setup roles created",flush=True)
        conn.execute("REVOKE CREATE ON SCHEMA public FROM PUBLIC")
        conn.execute("REVOKE TEMPORARY ON DATABASE ao_lab FROM PUBLIC")
        conn.execute("CREATE SCHEMA lab_checkpoint AUTHORIZATION lab_migration")
        conn.execute("CREATE SCHEMA lab_control AUTHORIZATION lab_migration")
        print("STAGE setup schemas created",flush=True)
        conn.execute("SET ROLE lab_migration")
        saver(conn).setup()
        print("STAGE setup checkpoint migration complete",flush=True)
        conn.execute("""
            CREATE TABLE lab_control.authority (
                scope_key text PRIMARY KEY CHECK (length(scope_key)=64),
                fence bigint NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true,
                approved boolean NOT NULL DEFAULT false, cancelled boolean NOT NULL DEFAULT false,
                budget integer NOT NULL DEFAULT 1, deadline timestamptz NOT NULL DEFAULT clock_timestamp()+interval '10 minutes'
            )
        """)
        conn.execute("""
            CREATE TABLE lab_control.ledger (
                scope_key text NOT NULL REFERENCES lab_control.authority(scope_key),
                effect text NOT NULL CHECK (effect IN ('research','synthesis')),
                attempts integer NOT NULL CHECK (attempts>0),
                PRIMARY KEY(scope_key,effect)
            )
        """)
        conn.execute("CREATE TABLE lab_control.baseline (scope_key text PRIMARY KEY REFERENCES lab_control.authority(scope_key), status text NOT NULL CHECK(status IN ('paused','done')))")
        print("STAGE setup fixture tables created",flush=True)
        conn.execute("GRANT USAGE ON SCHEMA lab_checkpoint,lab_control TO lab_worker")
        conn.execute("GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA lab_checkpoint TO lab_worker")
        conn.execute("REVOKE INSERT,UPDATE,DELETE ON lab_checkpoint.checkpoint_migrations FROM lab_worker")
        conn.execute("GRANT SELECT ON lab_control.authority TO lab_worker")
        conn.execute("GRANT SELECT,INSERT,UPDATE ON lab_control.ledger,lab_control.baseline TO lab_worker")
        conn.execute("GRANT USAGE ON SCHEMA lab_control TO lab_controller")
        conn.execute("GRANT SELECT,INSERT,UPDATE ON lab_control.authority TO lab_controller")
        conn.execute("RESET ROLE")
        print("STAGE setup grants complete",flush=True)
    print("PASS isolated setup/migration owner and fixture roles", flush=True)


def initialize_scope(controller, scope):
    controller.execute("INSERT INTO lab_control.authority(scope_key) VALUES (%s)", (scope.key,))


def lock_scope(conn, scope):
    return conn.execute("SELECT pg_try_advisory_lock(hashtextextended(%s,0)) AS acquired", (scope.key,)).fetchone()["acquired"]


def unlock(conn, scope):
    conn.execute("SELECT pg_advisory_unlock(hashtextextended(%s,0))", (scope.key,))


def claim(controller, scope):
    limit = time.monotonic() + 5
    while not lock_scope(controller, scope):
        if time.monotonic() >= limit:
            raise Denied()
        time.sleep(0.05)
    try:
        row = controller.execute("UPDATE lab_control.authority SET fence=fence+1 WHERE scope_key=%s AND active AND NOT cancelled RETURNING fence", (scope.key,)).fetchone()
        if row is None:
            raise Denied()
        return row["fence"]
    finally:
        unlock(controller, scope)


def mutate_authority(controller, scope, *, active=True, approved=False, cancelled=False, budget=1, expired=False):
    if not lock_scope(controller, scope):
        raise Denied()
    try:
        controller.execute("""UPDATE lab_control.authority SET active=%s,approved=%s,cancelled=%s,budget=%s,
            deadline=clock_timestamp()+CASE WHEN %s THEN interval '-1 second' ELSE interval '10 minutes' END WHERE scope_key=%s""",
            (active, approved, cancelled, budget, expired, scope.key))
    finally:
        unlock(controller, scope)


def check(conn, scope, fence, require_approval=False):
    if type(fence) is not int or fence < 1:
        raise Denied()
    row = conn.execute("""SELECT 1 FROM lab_control.authority WHERE scope_key=%s AND fence=%s AND active
        AND NOT cancelled AND budget>0 AND deadline>clock_timestamp() AND (NOT %s OR approved)""",
        (scope.key, fence, require_approval)).fetchone()
    if row is None:
        raise Denied()


@contextmanager
def guarded(conn, scope, fence, require_approval=False):
    if not lock_scope(conn, scope):
        raise Denied()
    try:
        check(conn, scope, fence, require_approval)
        yield
    finally:
        unlock(conn, scope)


def counts(conn, scope):
    rows = conn.execute("SELECT effect, attempts FROM lab_control.ledger WHERE scope_key=%s", (scope.key,)).fetchall()
    values = {row["effect"]: row["attempts"] for row in rows}
    return values.get("research",0), values.get("synthesis",0), int("synthesis" in values)


def effect(conn, scope, fence, name):
    changed=conn.execute("""INSERT INTO lab_control.ledger(scope_key,effect,attempts)
        SELECT scope_key,%s,1 FROM lab_control.authority WHERE scope_key=%s AND fence=%s
        AND active AND NOT cancelled AND budget>0 AND deadline>clock_timestamp() AND (NOT %s OR approved)
        ON CONFLICT (scope_key,effect) DO UPDATE SET attempts=lab_control.ledger.attempts+1""",
        (name, scope.key, fence, name == "synthesis"))
    if changed.rowcount != 1:
        raise Denied()


def barrier(phase):
    print(json.dumps({"kind":"barrier","phase":phase,"pid":os.getpid()}), flush=True)
    # Parent owns child, kills only at exactly this marker; bounded self-stop on lost parent.
    time.sleep(45)
    raise Denied()


def make_graph(conn, state, *, stop="none"):
    # The trusted caller holds the shared scope advisory lock across each invocation;
    # controller grant mutations use the same lock. No framework checkpoint is authority.
    def research(_):
        scope, fence = state
        effect(conn, scope, fence, "research")
        if stop == "research":
            barrier("research")
        return {"research": "research-v1"}

    def approval(_):
        value = interrupt({"gate": "approval-v1"})
        if value != "approve-v1":
            raise Denied()
        return {"approval": value}

    def synthesize(values):
        scope, fence = state
        if values.get("research") != "research-v1" or values.get("approval") != "approve-v1":
            raise Denied()
        effect(conn, scope, fence, "synthesis")
        if stop == "effect":
            barrier("effect")
        return {"synthesis": "complete-v1"}

    graph = StateGraph(State)
    graph.add_node("research", research)
    graph.add_node("approval", approval)
    graph.add_node("synthesis", synthesize)
    graph.add_edge(START, "research")
    graph.add_edge("research", "approval")
    graph.add_edge("approval", "synthesis")
    graph.add_edge("synthesis", END)
    compiled = graph.compile(checkpointer=saver(conn))
    serde=compiled.checkpointer.serde
    assert isinstance(serde,StrictSerializer) and not serde.pickle_fallback and serde._allowed_msgpack_modules is not True
    return compiled


def config(scope):
    return {"configurable": {"thread_id": scope.key}, "recursion_limit": 10}


def status(values):
    if not isinstance(values, dict) or set(values)-{"research","approval","synthesis","__interrupt__"}:
        raise Denied()
    if not values:
        return "empty"
    if values.get("research") != "research-v1":
        raise Denied()
    if "approval" in values and values["approval"] != "approve-v1":
        raise Denied()
    if "synthesis" in values:
        if values["synthesis"] != "complete-v1" or values.get("approval") != "approve-v1":
            raise Denied()
        return "done"
    return "paused"


def inspect_checkpoint(conn, scope):
    # Fixture observer only: proves durable server visibility across independent connections.
    graph = make_graph(conn, [scope, 0])
    return status(graph.get_state(config(scope)).values)


def corrupt_snapshot_for_fixture(conn, scope, fence):
    # Synthetic corruption of the lab's own state; never arbitrary payload decoder or product data.
    with guarded(conn, scope, fence):
        graph=make_graph(conn,[scope,fence])
        graph.update_state(config(scope), {"research":"invalid"}, as_node="research")


def invoke(graph, scope, operation, approval="approve-v1"):
    snapshot=graph.get_state(config(scope))
    previous=status(snapshot.values)
    exists=snapshot.created_at is not None
    if operation == "inspect":
        return previous
    if operation == "start" and exists:
        raise Denied()
    if operation in {"recover","resume"} and not exists:
        raise Denied()
    if operation == "recover" and previous == "done":
        return "done"  # reconciliation, never repeat committed work
    if operation == "resume" and previous != "paused":
        raise Denied()
    obj = {} if operation == "start" else Command(resume=approval) if operation == "resume" else None
    result = graph.invoke(obj, config(scope), durability="sync")
    return status(result)


def worker(input_data):
    scope = Scope(*input_data["scope"])
    fence, op, aproval, stop = (input_data[k] for k in ("fence", "operation", "approval", "barrier"))
    if op not in {"start","resume","recover","inspect"} or stop not in {"none","research","effect","committed"}:
        raise Denied()
    if op == "resume" and aproval != "approve-v1":
        raise Denied()
    with connect(input_data["runtime"]) as conn:
        with guarded(conn, scope, fence, op == "resume"):
            graph = make_graph(conn, [scope, fence], stop=stop)
            result = invoke(graph, scope, op, aproval)
            if stop == "committed":
                barrier("committed")
    return result


def authority(conn, runtime):
    row = conn.execute("SELECT ssl,version FROM pg_stat_ssl WHERE pid=pg_backend_pid()").fetchone()
    assert row and row["ssl"] and row["version"].startswith("TLS")
    assert psycopg.pq.version() >= 170000
    for query in ("CREATE TABLE lab_checkpoint.illegal(x int)", "UPDATE lab_control.authority SET fence=0"):
        try:
            conn.execute(query)
        except psycopg.errors.InsufficientPrivilege:
            pass
        else:
            raise AssertionError("Excessive runtime privilege")
    for kw in ({"bad_ca": True}, {"bad_host": True}):
        try:
            with connect(runtime, **kw):
                pass
        except psycopg.OperationalError:
            pass
        else:
            raise AssertionError("Bad TLS material accepted")
    closed=connect(runtime)
    closed.close()
    try:
        closed.execute("SELECT 1")
    except psycopg.Error:
        pass
    else:
        raise AssertionError("Closed connection accepted")


def graph_warm(runtime, pairs):
    result = []
    with connect(runtime) as conn:
        current = [None, None]
        graph = make_graph(conn, current)
        for scope, fence in pairs:
            current[:] = [scope, fence]
            t = time.perf_counter()
            with guarded(conn, scope, fence):
                assert invoke(graph, scope, "start") == "paused"
            with guarded(conn, scope, fence, True):
                assert invoke(graph, scope, "resume") == "done"
            result.append(round((time.perf_counter()-t)*1000,3))
    return result


def baseline_warm(runtime, pairs):
    result = []
    with connect(runtime) as conn:
        for scope, fence in pairs:
            t = time.perf_counter()
            with guarded(conn, scope, fence):
                with conn.transaction():
                    effect(conn, scope, fence, "research")
                    conn.execute("INSERT INTO lab_control.baseline VALUES (%s,'paused')", (scope.key,))
            with guarded(conn, scope, fence, True):
                with conn.transaction():
                    effect(conn, scope, fence, "synthesis")
                    conn.execute("UPDATE lab_control.baseline SET status='done' WHERE scope_key=%s AND status='paused'", (scope.key,))
            result.append(round((time.perf_counter()-t)*1000,3))
    return result

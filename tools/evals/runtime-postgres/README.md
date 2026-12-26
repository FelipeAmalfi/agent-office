# AO-113 — LangGraph PostgreSQL checkpoint laboratory (opt-in)

**Proposed, not a product dependency or deployment.** This lab follows
[ADR-0005](../../../docs/adr/0005-runtime-proof.md). The canonical Run/receipt
state machine in the application remains unchanged. The framework checkpoint
is recovery data, never authorization or evidence of an external effect.

## Pre-code acceptance and proof method

Independent QA and Guardian agreed L1–L6 before implementation. All input,
approval values, identities and effects are synthetic. No model, provider,
actual authorization, tool/network outside the disposable database, paid
calls or product schema. A failure is a valid negative result of the spike;
there is no manufactured historical RED. Runtime tests must execute on real
PostgreSQL TLS, not an SQLite or in-memory substitute.

| ID | Given / When / Then |
|---|---|
| L1 | Given separately initialized disposable TLS/SCRAM PostgreSQL and runtime role with checkpoint/ledger DML only, when deterministic graph research→approval→synthesis starts, then ordered typed checkpoint/evidence, server-derived canonical scoped thread key, no raw thread input, role cannot DDL or alter authority. |
| L2 | Given two independently committed phases research/checkpoint and synthetic effect ledger, when an owned child is killed at the pre-return barrier and a different child resumes, then checkpoint restores research and replays only needed work; count physical attempts and logical effect separately. |
| L3 | Given crash before a checkpoint's commit or lost response after durable commit, when a fresh child reads/resumes same intent, then last committed checkpoint converges, no partial visible state; distinguish app transaction proof and framework persistence rather than claim arbitrary crash boundaries. Divergent intent/scope denied. |
| L4 | Given same synthetic Run ID in different principal/Space scopes, two concurrent claimants and revoked/stale worker fencing, when guarded checkpoint reads/effects are attempted, then no cross-scope projection, old fence denied before saver access, authority remains in separate application fixture. Demonstrate controlled path, not arbitrary raw saver SQL across a hostile client; if framework cannot safely meet boundary, disqualify or explicitly defer. |
| L5 | Given paused synthetic approval and mismatch/revocation/cancel/deadline/budget, when resume requested, then no unauthorized progression/effect, only matching scoped explicit approval can advance; bounded child wait/attempts and measured zero model/provider calls. |
| L6 | Given wrong CA/hostname or connection loss, when lab attempts read/connect, then fail bounded with generic sanitized status, no secret or SQL cause, clean owned child/container only. Warm n≥3 and cold separate samples, elapsed median/range, peak RSS and database bytes; no SLO/hosting cost claims. |

## Isolation and prerequisites

Linux x86_64 CPython 3.12; fixed hash-pinned lab lock separate from
`backend/uv.lock`. Local Codex cloud has no Docker executable or local
PostgreSQL server. **No real PostgreSQL proof has executed locally**.
A dedicated disposable CI runner is needed, using the approved official
PostgreSQL digest already used by backend tests and an immutable official
Python linux/amd64 image. No new required checks or existing gate changes.

The reviewed candidate model: PostgreSQL container owns a network namespace
with `--network none`, no host port and no shared Docker socket. Python
containers join only this owned container's namespace, verify sole loopback
interfaces and no nonloopback routes, nonroot user, no additional capabilities,
read-only rootfs, bounded private temporary storage, mounted read-only wheels
and script. TLS ephemeral CA, 127.0.0.1 certificate SAN; verify-full, disable
GSS and ambient libpq options/service/passfile. Runtime conninfo supplied
privately to owned child stdin only, separate fixture admin setup and no admin
secret mounted in app/worker. Credentials generated in the run, never
committed; fixed output categories and numeric timings only. Explicit
`LANGGRAPH_STRICT_MSGPACK=true`, primitive state and no custom type
deserialization, no cache/Store/pickle. Runtime environment is allowlisted,
telemetry disabled, private home; no external provider/model/download during
execution. Fail closed if constraints cannot be verified.

## Acceptance evidence status

Pending real execution, dependency and runner review. No production claims.

## Exact dependency review and bounded runner plan

Local resolver selected 41 packages under the existing LangGraph exact pins:
remove SQLite-specific aiosqlite/checkpoint-sqlite/sqlite-vec; add
langgraph-checkpoint-postgres 3.3.0 (MIT), psycopg 3.3.11 and psycopg-pool
3.3.4 (both LGPL-3.0-only). All 41 selected artifacts and license metadata
matched exact PyPI published releases on 2026-12-26; fresh OSV query returned
zero IDs (not a security certification). Total compressed wheels 14,935,907
bytes, not a production image footprint. LGPL dynamic dependency use only,
no republishing/modification; distribution needs separate license review.
The exact PostgreSQL saver and checkpoint serializer wheel sources were
inspected after hash verification without installing/executing the package.
Official dependency pins and per-wheel digests in
[requirements.audit.json](requirements.audit.json); existing AO106
LangGraph advisory context in ADR-0005. The lab audit refuses redirects and
rechecks exact metadata/license/OSV before any wheel download/install; offline
pip uses require-hashes, no source distributions or untrusted package indexes.

Candidate Python image: official linux/amd64 3.12.16-trixie manifest
`sha256:389e902ef17f72e4f0675962b09a07e584f26fab3d15f927926cade9dfcfa6c4`,
verified via [Docker Hub official tag metadata](https://hub.docker.com/v2/repositories/library/python/tags/3.12.16-trixie).
PostgreSQL immutable digest matches current product integration fixture.
Versions/libpq, TLS, isolation and migrations require actual runner execution,
not inferred from metadata. Lab workflow is PR-only, path-scoped, read-only
permissions and no secrets, not a new required product gate.

The controller and worker use a shared scoped PostgreSQL advisory lock while
guarded nodes execute. Controller grants authority/fence before a worker reads
the saver and uses same lock for revoking; worker cannot mutate authority,
DDL or migration rows. Worker has DML on checkpoint tables and thus is not
a database sandbox against a malicious raw SQL client. Raw fixture observer
queries committed checkpoint only for test assertions and intentionally does
not use the worker command gate. Deadlines checked before invocation and
each synthetic effect; no distributed lease takeover while a live worker
holds the lock. This does not prove an atomic authorization check at every
framework write, arbitrary malicious checkpoint bytes, per-tenant RLS,
host/storage crash, third-party exactly-once, external tool effects, or
production HITL. If these are mandatory for runtime selection, the experiment
remains conditional and product lock untouched.

Crash barriers occur after durable ledger insert but before a node returns,
or after durable graph completion but before process response; not a claim
that every internal saver SQL transaction was individually interrupted.
Closed client and wrong-CA/hostname are tested; database-host loss, storage
failover and network blackhole remain outside this first bounded lab. Warm
baseline and LangGraph use three fresh synthetic scopes each on one reused
connection; cold wall times include child imports separately. RSS is parent
process high-water mark only, database bytes include both engines and fixtures.
No provider model or paid effects are configured.

The Trixie image was selected rather than Bookworm to support libpq 17+
strict `require_auth=scram-sha-256`, `sslcertmode=disable`, no passfile,
GSS disabled. [Debian libpq5](https://packages.debian.org/trixie/libs/libpq5)
and [PostgreSQL 17 connection parameters](https://www.postgresql.org/docs/17/libpq-connect.html)
provide expected capabilities; actual runner checks libpq version and fails
rather than downgrade. Strict serializer denies both legacy JSON and pickle
tags before decoding and checks compiled serializer configuration.
Budget is a binary synthetic admission gate, not metering. Configured
provider/model call count is zero by construction (no instrumentation of
an actual provider). A repeated start is denied and completed recovery is
read-only reconciliation; malformed typed snapshot, different workflow
version and unbound scope are tested in addition to same-run isolation.

### First actual runner attempt

Exact candidate `f0220d4c60fe7900586b28a69ada1bd3743b9205` lab CI
[51882877418](https://github.com/FelipeAmalfi/agent-office/actions/runs/51882877418/job/160406141545)
completed fresh audit and hash-verified wheel download, then failed at
disposable setup before acceptance. No graph, TLS client, crash, isolation
or timing result claimed. This is setup failure, not negative evidence
against LangGraph recovery. The diagnostic rework first reproduced 1 failed /
1 passed pure output regression (fixed diagnostic absent; arbitrary text
remains suppressed). Added exact allowlisted offline-install, entry and
migration markers and fixed exception categories, no raw exceptions.

Second attempt `75d59a51f545a55494190ae4cedbf056fcecf649`,
[51883295825](https://github.com/FelipeAmalfi/agent-office/actions/runs/51883295825/job/160407485444):
pure diagnostics tests, audit/download, offline install/check, entry isolation
and imports passed. First setup connection returned operational failure before
TLS-connected marker. No graph test. Hypothesis (not yet confirmed from the
previous container): default initdb loopback authentication might precede
the appended SCRAM rule when Python shares the PostgreSQL loopback namespace.
Specify official `POSTGRES_INITDB_ARGS` host/local SCRAM and verify actual
`pg_hba_file_rules` after strict TLS login; continue refusing any downgrade.
Bounded localhost socket reachability, numeric libpq and fixed connection
categories distinguish option/auth/CA/timeout failures without echoing
connection strings or messages.

Proof-verifier rework RED on previous candidate: 5 failures in 7 local tests
(wrong-mode marker substitutions, duplicate marker and both nonzero configured
call/effect fields accepted). Require exact unique phase marker sets, zero
configured calls/effects, and consistent finite three-sample medians/ranges.
Only output validated numeric metrics after a complete acceptance.

### Successful real attempt and final verifier rework

Exact `941e175b890416ca9f56ed5fa11632d380e85b41`,
[51883676274](https://github.com/FelipeAmalfi/agent-office/actions/runs/51883676274/job/160408747031):
real lab passed after explicit initdb SCRAM. Logs verify libpq 170012,
loopback isolation, TLS and HBA SCRAM, roles/migrations, every L1–L6
acceptance marker, two physical synthesis attempts/one logical effect,
and owned cleanup. Warm n=3 baseline median 2.159 ms (2.153–4.368);
LangGraph median 17.107 ms (11.919–41.360); cold first pause 1220.467 ms,
cold recovery 1144.064 ms; parent RSS 84176 KiB, combined DB 8263347 bytes;
zero configured model calls/external effects. These describe one fixture,
not production throughput or resource requirements.

Independent final verification found proof-output integrity gaps. Test-first
on that verified runtime head: 9 failing subcases across 12 pure tests
(STOP retained despite completion, duplicated JSON keys overwritten,
malformed/unknown proof records and missing setup TLS/HBA/migration stages
accepted). Final rework rejects known and unknown STOP or PASS claims outside
the expected sets, detects duplicate JSON keys at all nesting levels,
rejects malformed metric objects, and requires explicit setup proof stages.
No runtime, isolation, auth, dependency or benchmark change. Fresh exact
candidate CI must pass; earlier success is historical, not a replacement
for final verification.

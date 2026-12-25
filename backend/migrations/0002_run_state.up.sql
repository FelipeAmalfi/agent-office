-- Apply as dedicated non-superuser migration owner with privileges on schema
-- and SELECT/UPDATE/REFERENCES on membership. Runtime writer never owns these.
BEGIN;
DO $owner$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=CURRENT_USER AND rolsuper) THEN
        RAISE EXCEPTION 'Run migration requires non-superuser owner';
    END IF;
END
$owner$;

CREATE TABLE agent_office.run_grant (
    principal_id uuid NOT NULL,
    space_id uuid NOT NULL,
    allow_read boolean NOT NULL DEFAULT false,
    allow_create boolean NOT NULL DEFAULT false,
    allow_claim boolean NOT NULL DEFAULT false,
    allow_advance boolean NOT NULL DEFAULT false,
    allow_cancel boolean NOT NULL DEFAULT false,
    PRIMARY KEY (principal_id, space_id),
    FOREIGN KEY (principal_id, space_id)
        REFERENCES agent_office.space_membership(principal_id, space_id)
);
CREATE TABLE agent_office.run (
    principal_id uuid NOT NULL,
    space_id uuid NOT NULL,
    run_id uuid NOT NULL CHECK (substring(run_id::text,15,1)='4'
        AND substring(run_id::text,20,1) IN ('8','9','a','b')),
    workflow text COLLATE "C" NOT NULL CHECK (workflow='synthetic-two-specialists@1'),
    deadline bigint NOT NULL CHECK (deadline BETWEEN 1 AND 9007199254740991),
    status text COLLATE "C" NOT NULL CHECK (status IN ('queued','running','completed','failed','canceled')),
    revision integer NOT NULL CHECK (revision >= 0),
    fence integer NOT NULL CHECK (fence >= 0),
    evidence_count smallint NOT NULL CHECK (evidence_count BETWEEN 0 AND 2),
    lease_owner uuid,
    lease_expires_at bigint,
    last_tick bigint NOT NULL CHECK (last_tick BETWEEN 0 AND 9007199254740991),
    PRIMARY KEY (principal_id, space_id, run_id),
    FOREIGN KEY (principal_id, space_id)
        REFERENCES agent_office.space_membership(principal_id, space_id),
    CHECK (revision::bigint = fence::bigint + evidence_count
        + CASE WHEN status IN ('failed','canceled') THEN 1 ELSE 0 END),
    CHECK ((status='queued' AND fence=0 AND evidence_count=0)
        OR (status='running' AND fence>=1 AND evidence_count<2)
        OR (status='completed' AND fence>=1 AND evidence_count=2)
        OR (status='failed' AND fence>=1 AND evidence_count<2)
        OR (status='canceled' AND evidence_count<2
            AND (fence>0 OR (fence=0 AND evidence_count=0)))),
    CHECK (status='canceled' OR last_tick<deadline),
    CHECK ((status='running' AND lease_owner IS NOT NULL
           AND lease_expires_at IS NOT NULL
           AND substring(lease_owner::text,15,1)='4'
           AND substring(lease_owner::text,20,1) IN ('8','9','a','b')
           AND lease_expires_at BETWEEN 1 AND deadline AND last_tick<lease_expires_at)
        OR (status<>'running' AND lease_owner IS NULL AND lease_expires_at IS NULL))
);
CREATE TABLE agent_office.run_receipt (
    principal_id uuid NOT NULL,
    space_id uuid NOT NULL,
    operation text COLLATE "C" NOT NULL CHECK (operation IN ('create','cancel')),
    idempotency_key text COLLATE "C" NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9_-]{1,64}$'),
    intent text COLLATE "C" NOT NULL CHECK (intent ~ '^[0-9a-f]{64}$'),
    run_id uuid NOT NULL,
    workflow text COLLATE "C" NOT NULL CHECK (workflow='synthetic-two-specialists@1'),
    deadline bigint NOT NULL CHECK (deadline BETWEEN 1 AND 9007199254740991),
    status text COLLATE "C" NOT NULL,
    revision integer NOT NULL CHECK (revision>=0),
    fence integer NOT NULL CHECK (fence>=0),
    evidence_count smallint NOT NULL CHECK (evidence_count BETWEEN 0 AND 1),
    PRIMARY KEY (principal_id, space_id, operation, idempotency_key),
    UNIQUE (principal_id, space_id, run_id, operation),
    FOREIGN KEY (principal_id, space_id, run_id)
        REFERENCES agent_office.run(principal_id, space_id, run_id),
    CHECK ((operation='create' AND status='queued' AND revision=0 AND fence=0 AND evidence_count=0)
        OR (operation='cancel' AND status='canceled'
           AND revision::bigint=fence::bigint+evidence_count+1
           AND (fence>0 OR evidence_count=0)))
);

-- The writer has EXECUTE only, not UPDATE over authority. Lock order is
-- membership -> grant -> receipt/read + run. Revocation uses the same order.
CREATE FUNCTION agent_office.lock_run_grant(p_principal uuid, p_space uuid, p_operation text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $lock$
DECLARE permitted boolean;
BEGIN
    IF p_operation IS NULL OR p_operation NOT IN ('read','create','claim','advance','cancel') THEN
        RETURN false;
    END IF;
    PERFORM 1 FROM agent_office.space_membership AS m
     WHERE m.principal_id=p_principal AND m.space_id=p_space AND m.status='active' FOR UPDATE;
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    SELECT g.allow_read AND CASE p_operation
        WHEN 'read' THEN true WHEN 'create' THEN g.allow_create
        WHEN 'claim' THEN g.allow_claim WHEN 'advance' THEN g.allow_advance
        WHEN 'cancel' THEN g.allow_cancel ELSE false END
    INTO permitted FROM agent_office.run_grant AS g
    WHERE g.principal_id=p_principal AND g.space_id=p_space FOR UPDATE;
    RETURN COALESCE(permitted,false);
END;
$lock$;
REVOKE ALL ON FUNCTION agent_office.lock_run_grant(uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON agent_office.run_grant, agent_office.run, agent_office.run_receipt FROM PUBLIC;
COMMIT;

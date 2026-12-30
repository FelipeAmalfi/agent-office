-- This capability is CREATE only; apply as the original non-login migration owner.
-- Do not grant it to a production login here. Database roles are not end-user identity.
BEGIN;
DO $owner$
DECLARE owner_oid oid;
BEGIN
    SELECT r.oid INTO owner_oid FROM pg_catalog.pg_roles AS r
      WHERE r.rolname=CURRENT_USER AND NOT (
        r.rolcanlogin OR r.rolsuper OR r.rolcreatedb OR r.rolcreaterole
        OR r.rolreplication OR r.rolbypassrls);
    IF owner_oid IS NULL OR EXISTS (
        SELECT 1 FROM pg_catalog.pg_auth_members AS a WHERE a.member=owner_oid
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_class AS c
        WHERE c.oid=pg_catalog.to_regclass('agent_office.run') AND c.relowner=owner_oid
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_class AS c
        WHERE c.oid=pg_catalog.to_regclass('agent_office.run_receipt') AND c.relowner=owner_oid
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_proc AS p
        WHERE p.oid=pg_catalog.to_regprocedure('agent_office.lock_run_grant(uuid,uuid,text)')
            AND p.proowner=owner_oid
    ) THEN
        RAISE EXCEPTION 'CREATE capability requires original restricted migration owner';
    END IF;
END
$owner$;

CREATE FUNCTION agent_office.create_synthetic_run(
    p_principal uuid, p_space uuid, p_run uuid, p_workflow text, p_key text, p_deadline bigint
)
RETURNS TABLE (
    out_principal uuid, out_space uuid, out_run uuid, out_workflow text,
    out_deadline bigint, out_status text, out_revision integer
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $create$
DECLARE
    request_intent text;
    saved record;
    tick bigint;
    inserted bigint;
BEGIN
    -- Typed UUIDs retain semantic v4/variant; textual canonicality is a future HTTP concern.
    IF p_principal IS NULL OR p_space IS NULL OR p_run IS NULL OR EXISTS (
        SELECT 1 FROM pg_catalog.unnest(ARRAY[p_principal,p_space,p_run]) AS ids(id)
        WHERE pg_catalog.substr(ids.id::text,15,1)<>'4'
           OR pg_catalog.substr(ids.id::text,20,1) NOT IN ('8','9','a','b')
    ) OR p_workflow IS DISTINCT FROM 'synthetic-two-specialists@1' OR p_key IS NULL
      OR pg_catalog.octet_length(p_key) NOT BETWEEN 1 AND 64
      OR p_deadline IS NULL OR p_deadline NOT BETWEEN 1 AND 9007199254740991
    THEN
        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Invalid run request';
    END IF;
    IF p_key COLLATE pg_catalog."C" ~ '[^A-Za-z0-9_-]' THEN
        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Invalid run request';
    END IF;
    -- Same authority and lock order as the durable writer; literal CREATE also requires READ.
    IF agent_office.lock_run_grant(p_principal,p_space,'create') IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Run unavailable';
    END IF;
    request_intent := pg_catalog.encode(
        pg_catalog.sha256(pg_catalog.convert_to(
            'v1:create:' || p_run::text || ':' || p_deadline::text, 'UTF8'
        )), 'hex'
    );
    SELECT r.run_id,r.intent,r.workflow,r.deadline,r.status,r.revision,r.fence,r.evidence_count
      INTO saved FROM agent_office.run_receipt AS r
      WHERE r.principal_id=p_principal AND r.space_id=p_space
        AND r.operation='create' AND r.idempotency_key=p_key;
    IF FOUND THEN
        IF saved.run_id IS DISTINCT FROM p_run OR saved.intent IS DISTINCT FROM request_intent THEN
            RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='Run conflict';
        END IF;
        IF saved.workflow IS DISTINCT FROM p_workflow
            OR saved.deadline IS DISTINCT FROM p_deadline
            OR saved.status IS DISTINCT FROM 'queued' OR saved.revision IS DISTINCT FROM 0
            OR saved.fence IS DISTINCT FROM 0 OR saved.evidence_count IS DISTINCT FROM 0
        THEN
            RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Run operation failed';
        END IF;
    ELSE
        -- Sample the database clock only after the shared authorization locks.
        tick := pg_catalog.floor(EXTRACT(epoch FROM pg_catalog.clock_timestamp()))::bigint;
        IF tick NOT BETWEEN 0 AND 9007199254740991 OR tick>=p_deadline THEN
            RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='Run conflict';
        END IF;
        INSERT INTO agent_office.run
            (principal_id,space_id,run_id,workflow,deadline,status,revision,fence,evidence_count,
             lease_owner,lease_expires_at,last_tick)
        VALUES (p_principal,p_space,p_run,p_workflow,p_deadline,'queued',0,0,0,NULL,NULL,tick)
        ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS inserted=ROW_COUNT;
        IF inserted<>1 THEN
            RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='Run conflict';
        END IF;
        INSERT INTO agent_office.run_receipt
            (principal_id,space_id,run_id,operation,idempotency_key,intent,workflow,deadline,
             status,revision,fence,evidence_count)
        VALUES (p_principal,p_space,p_run,'create',p_key,request_intent,p_workflow,p_deadline,
                'queued',0,0,0);
    END IF;
    -- Original creation receipt, never the later authoritative Run or private fields.
    RETURN QUERY SELECT p_principal,p_space,p_run,p_workflow,p_deadline,'queued'::text,0;
EXCEPTION
    -- The handler rolls back any writes made by the function before emitting fixed errors.
    WHEN invalid_parameter_value THEN
        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Invalid run request';
    WHEN insufficient_privilege THEN
        RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Run unavailable';
    WHEN unique_violation THEN
        RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='Run conflict';
    WHEN check_violation THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Run operation failed';
    WHEN OTHERS THEN
        RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Run operation failed';
END
$create$;
REVOKE ALL ON FUNCTION agent_office.create_synthetic_run(uuid,uuid,uuid,text,text,bigint) FROM PUBLIC;
COMMIT;

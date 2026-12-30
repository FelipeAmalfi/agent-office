-- Remove only the command capability; existing Runs and receipts survive.
BEGIN;
DROP FUNCTION agent_office.create_synthetic_run(uuid,uuid,uuid,text,text,bigint);
COMMIT;

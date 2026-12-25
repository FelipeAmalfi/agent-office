-- Destructive rollback only on explicitly selected disposable DB.
BEGIN;
DROP FUNCTION agent_office.lock_run_grant(uuid,uuid,text);
DROP TABLE agent_office.run_receipt;
DROP TABLE agent_office.run;
DROP TABLE agent_office.run_grant;
COMMIT;

-- Destructive inverse, for disposable migration-test databases ONLY.
BEGIN;
DROP TABLE agent_office.subject_binding;
DROP TABLE agent_office.space_membership;
DROP TABLE agent_office.space;
DROP TABLE agent_office.principal;
DROP SCHEMA agent_office;
COMMIT;

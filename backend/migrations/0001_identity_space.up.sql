-- Apply only against an explicitly selected empty database, as migration owner.
BEGIN;
CREATE SCHEMA agent_office;
REVOKE ALL ON SCHEMA agent_office FROM PUBLIC;

CREATE TABLE agent_office.principal (
    id uuid PRIMARY KEY CHECK (substring(id::text, 15, 1) = '4'
                               AND substring(id::text, 20, 1) IN ('8', '9', 'a', 'b'))
);

CREATE TABLE agent_office.space (
    id uuid PRIMARY KEY CHECK (substring(id::text, 15, 1) = '4'
                               AND substring(id::text, 20, 1) IN ('8', '9', 'a', 'b')),
    display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 120
                                    AND display_name ~ '[^[:space:]]'
                                    AND display_name !~ '[[:cntrl:]]'),
    currency text COLLATE "C" NOT NULL CHECK (currency IN ('BRL', 'USD')),
    limit_minor integer NOT NULL CHECK (limit_minor >= 0)
);

CREATE TABLE agent_office.space_membership (
    principal_id uuid NOT NULL REFERENCES agent_office.principal(id),
    space_id uuid NOT NULL REFERENCES agent_office.space(id),
    status text COLLATE "C" NOT NULL CHECK (status IN ('active', 'revoked')),
    role text COLLATE "C" NOT NULL CHECK (role IN ('owner', 'member')),
    PRIMARY KEY (principal_id, space_id)
);
CREATE INDEX space_membership_space_idx ON agent_office.space_membership(space_id);

CREATE TABLE agent_office.subject_binding (
    issuer text COLLATE "C" NOT NULL CHECK (
        char_length(issuer) BETWEEN 1 AND 512
        AND issuer ~ '^https://[^/?#@]+(/|$)'
        AND issuer !~ '[^!-~]'
        AND strpos(issuer, '?') = 0 AND strpos(issuer, '#') = 0
        AND strpos(issuer, chr(92)) = 0
    ),
    subject text COLLATE "C" NOT NULL CHECK (
        char_length(subject) BETWEEN 1 AND 255 AND subject !~ '[^!-~]'
    ),
    principal_id uuid NOT NULL REFERENCES agent_office.principal(id),
    active boolean NOT NULL,
    PRIMARY KEY (issuer, subject)
);
CREATE INDEX subject_binding_principal_idx ON agent_office.subject_binding(principal_id);

COMMIT;

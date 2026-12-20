-- "Esqueci minha senha": one-time 6-digit codes sent by e-mail.
-- Platform-owned like identities, sessions and auth_signin_limits: no tenant runtime
-- access; only the API's privileged path reads or writes it. Only a salted hash of
-- the code is stored; a code expires in 15 minutes, allows 5 attempts and is single use.
BEGIN;

CREATE TABLE password_reset_codes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 identity_id uuid NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
 code_salt text NOT NULL CHECK(char_length(code_salt)=32),
 code_hash text NOT NULL CHECK(char_length(code_hash)=64),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 expires_at timestamptz NOT NULL,
 used_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(expires_at>created_at)
);
CREATE INDEX password_reset_codes_identity_idx ON password_reset_codes(identity_id,created_at DESC);
ALTER TABLE password_reset_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_reset_codes FORCE ROW LEVEL SECURITY;
CREATE POLICY password_reset_codes_no_tenant ON password_reset_codes TO app_runtime USING(false) WITH CHECK(false);
REVOKE ALL ON password_reset_codes FROM PUBLIC,app_runtime;

COMMIT;

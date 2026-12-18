-- Pix direct settlement (phase 1): the company pays the professional directly by Pix.
-- The platform never holds funds: it renders a static BR Code for the professional's
-- own key and records the company's declaration and the professional's confirmation.
-- earnings_ledger and payment_events (external, provider-verified facts) are untouched.
BEGIN;

-- Identity-owned payout key, same boundary as professional_preferences:
-- no tenant runtime access; the API reads it with the identity/owner path only.
CREATE TABLE professional_pix_keys(
 identity_id uuid PRIMARY KEY REFERENCES identities(id) ON DELETE CASCADE,
 key_type text NOT NULL CHECK(key_type IN('cpf','cnpj','email','phone','random')),
 pix_key text NOT NULL CHECK(char_length(pix_key) BETWEEN 1 AND 77),
 holder_name text NOT NULL CHECK(char_length(holder_name) BETWEEN 1 AND 100),
 revision bigint NOT NULL CHECK(revision>0 AND revision<=9007199254740991),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE professional_pix_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE professional_pix_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY professional_pix_keys_no_tenant ON professional_pix_keys TO app_runtime USING(false) WITH CHECK(false);
REVOKE ALL ON professional_pix_keys FROM PUBLIC,app_runtime;

-- Tenant-owned settlement for one completed assignment.
CREATE TABLE assignment_pix_settlements(
 assignment_id uuid PRIMARY KEY,
 tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 professional_id uuid NOT NULL REFERENCES professional_profiles(id) ON DELETE RESTRICT,
 amount_cents integer NOT NULL CHECK(amount_cents>0 AND amount_cents<=99999999999),
 key_type text CHECK(key_type IS NULL OR key_type IN('cpf','cnpj','email','phone','random')),
 pix_key text CHECK(pix_key IS NULL OR char_length(pix_key) BETWEEN 1 AND 77),
 holder_name text CHECK(holder_name IS NULL OR char_length(holder_name) BETWEEN 1 AND 100),
 txid text NOT NULL UNIQUE CHECK(txid ~ '^[A-Za-z0-9]{1,25}$'),
 brcode text CHECK(brcode IS NULL OR char_length(brcode) BETWEEN 50 AND 512),
 created_by_identity_id uuid NOT NULL REFERENCES identities(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 company_paid_at timestamptz,
 company_paid_by_identity_id uuid REFERENCES identities(id) ON DELETE RESTRICT,
 professional_confirmed_at timestamptz,
 CHECK((company_paid_at IS NULL)=(company_paid_by_identity_id IS NULL)),
 CHECK(professional_confirmed_at IS NULL OR company_paid_at IS NOT NULL),
 CONSTRAINT assignment_pix_settlements_assignment_tenant_fk
  FOREIGN KEY(assignment_id,tenant_id) REFERENCES work_assignments(id,tenant_id) ON DELETE RESTRICT
);
CREATE INDEX assignment_pix_settlements_tenant_idx ON assignment_pix_settlements(tenant_id,created_at DESC);
CREATE INDEX assignment_pix_settlements_professional_idx ON assignment_pix_settlements(professional_id);
ALTER TABLE assignment_pix_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_pix_settlements FORCE ROW LEVEL SECURITY;
CREATE POLICY assignment_pix_settlements_tenant_isolation ON assignment_pix_settlements
 USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)
 WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
GRANT SELECT,INSERT,UPDATE ON assignment_pix_settlements TO app_runtime;

-- Settlements are financial records: no deletes from the runtime, and once declared
-- paid / confirmed the timestamps cannot be cleared or rewritten.
CREATE FUNCTION assignment_pix_settlements_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path=public,pg_temp AS $$
BEGIN
 -- tenant_id moves are rejected by RLS (42501) and the (assignment_id,tenant_id) FK.
 IF NEW.assignment_id<>OLD.assignment_id OR NEW.professional_id<>OLD.professional_id
    OR NEW.amount_cents<>OLD.amount_cents OR NEW.txid<>OLD.txid OR NEW.created_by_identity_id<>OLD.created_by_identity_id
    OR NEW.created_at<>OLD.created_at THEN
  RAISE EXCEPTION 'pix_settlement_immutable' USING ERRCODE='P0001';
 END IF;
 IF OLD.company_paid_at IS NOT NULL AND (NEW.company_paid_at IS DISTINCT FROM OLD.company_paid_at OR NEW.company_paid_by_identity_id IS DISTINCT FROM OLD.company_paid_by_identity_id) THEN
  RAISE EXCEPTION 'pix_settlement_paid_immutable' USING ERRCODE='P0001';
 END IF;
 IF OLD.professional_confirmed_at IS NOT NULL AND NEW.professional_confirmed_at IS DISTINCT FROM OLD.professional_confirmed_at THEN
  RAISE EXCEPTION 'pix_settlement_confirmed_immutable' USING ERRCODE='P0001';
 END IF;
 IF OLD.company_paid_at IS NOT NULL AND (NEW.key_type IS DISTINCT FROM OLD.key_type OR NEW.pix_key IS DISTINCT FROM OLD.pix_key OR NEW.brcode IS DISTINCT FROM OLD.brcode)
    AND NOT (NEW.pix_key IS NULL AND NEW.holder_name IS NULL AND NEW.brcode IS NULL AND NEW.key_type IS NULL) THEN
  RAISE EXCEPTION 'pix_settlement_key_immutable_after_payment' USING ERRCODE='P0001';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assignment_pix_settlements_guard BEFORE UPDATE ON assignment_pix_settlements
 FOR EACH ROW EXECUTE FUNCTION assignment_pix_settlements_guard();

COMMIT;

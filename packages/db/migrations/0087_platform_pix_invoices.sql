-- Pix through the platform (invoice): the company pays one invoice to HSIT via the
-- payment provider (Asaas) and the platform transfers to each professional's Pix key.
-- Provider facts are also written to payment_events (captured / payout_*), the existing
-- financial event ledger. An assignment is settled by exactly one method: platform
-- invoice or direct Pix (0086), enforced below in both directions.
BEGIN;

-- Billing identity of the company, required by the provider to issue the charge.
CREATE TABLE company_billing_profiles(
 tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
 legal_name text NOT NULL CHECK(char_length(legal_name) BETWEEN 1 AND 120),
 document text NOT NULL CHECK(document ~ '^([0-9]{11}|[0-9]{14})$'),
 email text CHECK(email IS NULL OR char_length(email) BETWEEN 3 AND 254),
 provider_customer_id text CHECK(provider_customer_id IS NULL OR char_length(provider_customer_id) BETWEEN 1 AND 100),
 revision bigint NOT NULL CHECK(revision>0 AND revision<=9007199254740991),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE company_billing_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_billing_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY company_billing_profiles_tenant_isolation ON company_billing_profiles
 USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)
 WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
GRANT SELECT,INSERT,UPDATE ON company_billing_profiles TO app_runtime;

CREATE TABLE company_invoices(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 number integer NOT NULL CHECK(number>0),
 status text NOT NULL CHECK(status IN('awaiting_payment','paid','canceled')),
 amount_cents integer NOT NULL CHECK(amount_cents>0 AND amount_cents<=99999999999),
 provider text NOT NULL CHECK(provider='asaas'),
 provider_payment_id text UNIQUE CHECK(provider_payment_id IS NULL OR char_length(provider_payment_id) BETWEEN 1 AND 100),
 pix_payload text CHECK(pix_payload IS NULL OR char_length(pix_payload) BETWEEN 1 AND 1024),
 pix_qr_png_base64 text CHECK(pix_qr_png_base64 IS NULL OR char_length(pix_qr_png_base64)<=200000),
 pix_expires_at timestamptz,
 created_by_identity_id uuid NOT NULL REFERENCES identities(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 paid_at timestamptz,
 canceled_at timestamptz,
 UNIQUE(tenant_id,number),
 UNIQUE(id,tenant_id),
 CHECK((status='paid')=(paid_at IS NOT NULL)),
 CHECK((status='canceled')=(canceled_at IS NOT NULL))
);
CREATE UNIQUE INDEX company_invoices_one_open_per_tenant ON company_invoices(tenant_id) WHERE status='awaiting_payment';
ALTER TABLE company_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY company_invoices_tenant_isolation ON company_invoices
 USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)
 WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
GRANT SELECT,INSERT,UPDATE ON company_invoices TO app_runtime;

CREATE TABLE company_invoice_items(
 invoice_id uuid NOT NULL,
 tenant_id uuid NOT NULL,
 assignment_id uuid NOT NULL,
 amount_cents integer NOT NULL CHECK(amount_cents>0),
 released_at timestamptz,
 PRIMARY KEY(invoice_id,assignment_id),
 FOREIGN KEY(invoice_id,tenant_id) REFERENCES company_invoices(id,tenant_id) ON DELETE RESTRICT,
 FOREIGN KEY(assignment_id,tenant_id) REFERENCES work_assignments(id,tenant_id) ON DELETE RESTRICT
);
-- An assignment can be in at most one invoice that is not canceled (released).
CREATE UNIQUE INDEX company_invoice_items_active_assignment ON company_invoice_items(assignment_id) WHERE released_at IS NULL;
ALTER TABLE company_invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_invoice_items FORCE ROW LEVEL SECURITY;
CREATE POLICY company_invoice_items_tenant_isolation ON company_invoice_items
 USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)
 WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
GRANT SELECT,INSERT,UPDATE ON company_invoice_items TO app_runtime;

-- Transfer from the platform to the professional for one paid invoice item.
CREATE TABLE professional_payouts(
 assignment_id uuid PRIMARY KEY,
 tenant_id uuid NOT NULL,
 invoice_id uuid NOT NULL,
 professional_id uuid NOT NULL REFERENCES professional_profiles(id) ON DELETE RESTRICT,
 amount_cents integer NOT NULL CHECK(amount_cents>0),
 key_type text CHECK(key_type IS NULL OR key_type IN('cpf','cnpj','email','phone','random')),
 pix_key text CHECK(pix_key IS NULL OR char_length(pix_key) BETWEEN 1 AND 77),
 status text NOT NULL CHECK(status IN('awaiting_key','pending','sent','paid','failed')),
 provider_transfer_id text UNIQUE CHECK(provider_transfer_id IS NULL OR char_length(provider_transfer_id) BETWEEN 1 AND 100),
 failure_reason text CHECK(failure_reason IS NULL OR char_length(failure_reason)<=200),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 paid_at timestamptz,
 CHECK((status='paid')=(paid_at IS NOT NULL)),
 FOREIGN KEY(invoice_id,tenant_id) REFERENCES company_invoices(id,tenant_id) ON DELETE RESTRICT,
 FOREIGN KEY(assignment_id,tenant_id) REFERENCES work_assignments(id,tenant_id) ON DELETE RESTRICT
);
CREATE INDEX professional_payouts_professional_idx ON professional_payouts(professional_id);
CREATE INDEX professional_payouts_status_idx ON professional_payouts(status) WHERE status IN('awaiting_key','pending','sent');
ALTER TABLE professional_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE professional_payouts FORCE ROW LEVEL SECURITY;
CREATE POLICY professional_payouts_tenant_isolation ON professional_payouts
 USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)
 WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
GRANT SELECT,INSERT,UPDATE ON professional_payouts TO app_runtime;

-- One settlement method per assignment, whichever is attempted first wins.
CREATE FUNCTION reject_direct_pix_when_invoiced() RETURNS trigger LANGUAGE plpgsql
SET search_path=public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM company_invoice_items i WHERE i.assignment_id=NEW.assignment_id AND i.released_at IS NULL) THEN
  RAISE EXCEPTION 'assignment_in_platform_invoice' USING ERRCODE='P0001';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assignment_pix_settlements_not_invoiced BEFORE INSERT ON assignment_pix_settlements
 FOR EACH ROW EXECUTE FUNCTION reject_direct_pix_when_invoiced();

CREATE FUNCTION reject_invoice_item_when_direct_pix() RETURNS trigger LANGUAGE plpgsql
SET search_path=public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM assignment_pix_settlements s WHERE s.assignment_id=NEW.assignment_id) THEN
  RAISE EXCEPTION 'assignment_has_direct_pix' USING ERRCODE='P0001';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER company_invoice_items_not_direct_pix BEFORE INSERT ON company_invoice_items
 FOR EACH ROW EXECUTE FUNCTION reject_invoice_item_when_direct_pix();

COMMIT;

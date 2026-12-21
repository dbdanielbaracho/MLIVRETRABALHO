-- "Sobre a empresa" on the Oportunidade screen (master document, Figura 1, profissional › 2):
-- share with professionals how many professionals came back to work for a company.
-- NETWORK_SHARED aggregate only (two counts per company), like marketplace_company_reputation;
-- assignments themselves stay tenant-owned. Maintained only by a trigger.
BEGIN;

CREATE TABLE IF NOT EXISTS marketplace_company_return (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  professionals_worked integer NOT NULL CHECK (professionals_worked > 0),
  professionals_returned integer NOT NULL CHECK (professionals_returned >= 0 AND professionals_returned <= professionals_worked),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE marketplace_company_return IS 'NETWORK_SHARED aggregate: professionals with 1+ and 2+ completed assignments per company; individual assignments remain tenant-owned.';

INSERT INTO marketplace_company_return(tenant_id, professionals_worked, professionals_returned, updated_at)
SELECT tenant_id, COUNT(*)::int, COUNT(*) FILTER (WHERE completed >= 2)::int, now()
FROM (SELECT tenant_id, professional_id, COUNT(*) AS completed FROM work_assignments WHERE status = 'completed' GROUP BY tenant_id, professional_id) per_professional
GROUP BY tenant_id
ON CONFLICT(tenant_id) DO UPDATE SET
  professionals_worked=EXCLUDED.professionals_worked,
  professionals_returned=EXCLUDED.professionals_returned,
  updated_at=now();

CREATE OR REPLACE FUNCTION refresh_marketplace_company_return() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  target_tenant uuid;
  worked integer;
  returned integer;
BEGIN
  target_tenant := COALESCE(NEW.tenant_id, OLD.tenant_id);

  SELECT COUNT(*)::int, COUNT(*) FILTER (WHERE completed >= 2)::int
  INTO worked, returned
  FROM (SELECT professional_id, COUNT(*) AS completed FROM work_assignments
        WHERE tenant_id=target_tenant AND status='completed' GROUP BY professional_id) per_professional;

  IF worked = 0 THEN
    DELETE FROM marketplace_company_return WHERE tenant_id=target_tenant;
  ELSE
    INSERT INTO marketplace_company_return(tenant_id, professionals_worked, professionals_returned, updated_at)
    VALUES(target_tenant, worked, returned, now())
    ON CONFLICT(tenant_id) DO UPDATE SET
      professionals_worked=EXCLUDED.professionals_worked,
      professionals_returned=EXCLUDED.professionals_returned,
      updated_at=now();
  END IF;

  RETURN COALESCE(NEW, OLD);
END $$;

REVOKE ALL ON FUNCTION refresh_marketplace_company_return() FROM PUBLIC;

DROP TRIGGER IF EXISTS work_assignments_marketplace_company_return ON work_assignments;
CREATE TRIGGER work_assignments_marketplace_company_return
AFTER INSERT OR UPDATE OF status OR DELETE ON work_assignments
FOR EACH ROW EXECUTE FUNCTION refresh_marketplace_company_return();

GRANT SELECT ON marketplace_company_return TO app_runtime;

COMMIT;

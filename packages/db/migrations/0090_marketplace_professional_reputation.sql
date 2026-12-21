-- "Completar equipe" (master document, Figura 1, empresa › 3): each professional shows the number of
-- completed jobs and the average rating across the whole platform, not only inside one company.
-- NETWORK_SHARED aggregate only (counts and average per professional), like marketplace_company_reputation;
-- assignments and ratings stay tenant-owned. Maintained only by triggers.
BEGIN;

CREATE TABLE IF NOT EXISTS marketplace_professional_reputation (
  professional_id uuid PRIMARY KEY REFERENCES professional_profiles(id) ON DELETE CASCADE,
  completed_count integer NOT NULL DEFAULT 0 CHECK (completed_count >= 0),
  rating_count integer NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
  average_rating numeric(3,2) CHECK (average_rating IS NULL OR average_rating BETWEEN 1 AND 5),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE marketplace_professional_reputation IS 'NETWORK_SHARED aggregate: completed assignments and company ratings per professional; individual rows remain tenant-owned.';

INSERT INTO marketplace_professional_reputation(professional_id, completed_count, rating_count, average_rating, updated_at)
SELECT p.id,
  (SELECT COUNT(*)::int FROM work_assignments wa WHERE wa.professional_id=p.id AND wa.status='completed'),
  (SELECT COUNT(*)::int FROM work_ratings wr WHERE wr.professional_id=p.id),
  (SELECT ROUND(AVG(wr.score)::numeric,2) FROM work_ratings wr WHERE wr.professional_id=p.id),
  now()
FROM professional_profiles p
WHERE EXISTS(SELECT 1 FROM work_assignments wa WHERE wa.professional_id=p.id AND wa.status='completed')
   OR EXISTS(SELECT 1 FROM work_ratings wr WHERE wr.professional_id=p.id)
ON CONFLICT(professional_id) DO UPDATE SET
  completed_count=EXCLUDED.completed_count, rating_count=EXCLUDED.rating_count, average_rating=EXCLUDED.average_rating, updated_at=now();

CREATE OR REPLACE FUNCTION refresh_marketplace_professional_reputation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  target uuid;
  done integer;
  rated integer;
  average numeric(3,2);
BEGIN
  target := COALESCE(NEW.professional_id, OLD.professional_id);
  SELECT COUNT(*)::int INTO done FROM work_assignments WHERE professional_id=target AND status='completed';
  SELECT COUNT(*)::int, ROUND(AVG(score)::numeric,2) INTO rated, average FROM work_ratings WHERE professional_id=target;
  IF done = 0 AND rated = 0 THEN
    DELETE FROM marketplace_professional_reputation WHERE professional_id=target;
  ELSIF EXISTS(SELECT 1 FROM professional_profiles WHERE id=target) THEN
    INSERT INTO marketplace_professional_reputation(professional_id, completed_count, rating_count, average_rating, updated_at)
    VALUES(target, done, rated, average, now())
    ON CONFLICT(professional_id) DO UPDATE SET
      completed_count=EXCLUDED.completed_count, rating_count=EXCLUDED.rating_count, average_rating=EXCLUDED.average_rating, updated_at=now();
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;

REVOKE ALL ON FUNCTION refresh_marketplace_professional_reputation() FROM PUBLIC;

DROP TRIGGER IF EXISTS work_assignments_marketplace_professional_reputation ON work_assignments;
CREATE TRIGGER work_assignments_marketplace_professional_reputation
AFTER INSERT OR UPDATE OF status OR DELETE ON work_assignments
FOR EACH ROW EXECUTE FUNCTION refresh_marketplace_professional_reputation();

DROP TRIGGER IF EXISTS work_ratings_marketplace_professional_reputation ON work_ratings;
CREATE TRIGGER work_ratings_marketplace_professional_reputation
AFTER INSERT OR UPDATE OF score OR DELETE ON work_ratings
FOR EACH ROW EXECUTE FUNCTION refresh_marketplace_professional_reputation();

GRANT SELECT ON marketplace_professional_reputation TO app_runtime;

COMMIT;

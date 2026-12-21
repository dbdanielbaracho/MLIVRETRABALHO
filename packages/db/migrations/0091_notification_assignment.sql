-- Notifications lead straight to the relevant action (Documento da Verdade, 36.1):
-- a notification about a job keeps which work assignment it refers to.
BEGIN;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS assignment_id uuid REFERENCES work_assignments(id) ON DELETE SET NULL;
COMMIT;

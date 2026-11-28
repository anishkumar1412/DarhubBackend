-- Pilot document verification: schema + permissions, as plain SQL for pgAdmin.
-- Same result as migrations/20261124000001-add-document-verification.cjs plus the two new privileges from the RBAC seeder.
-- Safe to run again (every statement checks first). Run it BEFORE deploying the backend that contains the feature:
-- the new code reads USER_DOCUMENTS.status and will fail on a database that does not have the column yet.

BEGIN;

-- 1. Review state on every document. Existing rows become PENDING, i.e. they appear in the admin panel's queue.
ALTER TABLE "USER_DOCUMENTS" ADD COLUMN IF NOT EXISTS status           VARCHAR(20) NOT NULL DEFAULT 'PENDING';
ALTER TABLE "USER_DOCUMENTS" ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE "USER_DOCUMENTS" ADD COLUMN IF NOT EXISTS reviewed_by      INTEGER;
ALTER TABLE "USER_DOCUMENTS" ADD COLUMN IF NOT EXISTS reviewed_on      TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS user_documents_status_idx    ON "USER_DOCUMENTS" (status, is_active);
CREATE INDEX IF NOT EXISTS user_documents_user_type_idx ON "USER_DOCUMENTS" (user_id, document_type);

-- 2. One row per approve / reject decision (kept when the document is replaced)
CREATE TABLE IF NOT EXISTS "USER_DOCUMENT_REVIEW" (
  id            BIGSERIAL PRIMARY KEY,
  document_id   INTEGER,
  user_id       INTEGER      NOT NULL,
  document_type INTEGER      NOT NULL,
  document_url  VARCHAR(255),
  action        VARCHAR(20)  NOT NULL,
  reason        TEXT,
  reviewed_by   INTEGER,
  created_on    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_document_review_user_type_idx ON "USER_DOCUMENT_REVIEW" (user_id, document_type);
CREATE INDEX IF NOT EXISTS user_document_review_document_idx  ON "USER_DOCUMENT_REVIEW" (document_id);

-- 3. Privileges
INSERT INTO "MASTER_PRIVILAGE" (privilage_name, privilage_desc, is_active, created_on, "createdAt", "updatedAt")
SELECT v.name, v.descr, true, now(), now(), now()
FROM (VALUES
  ('documents:view',   'View pilot documents awaiting verification'),
  ('documents:review', 'Approve or reject pilot documents')
) AS v(name, descr)
WHERE NOT EXISTS (SELECT 1 FROM "MASTER_PRIVILAGE" p WHERE p.privilage_name = v.name);

-- super_admin holds every privilege; manager gets both by default
INSERT INTO "MASTER_ROLE_PRIVILAGE" (role_id, privilage_id, is_active, created_on, "createdAt", "updatedAt")
SELECT r.id, p.id, true, now(), now(), now()
FROM "MASTER_ROLE" r
JOIN "MASTER_PRIVILAGE" p ON p.privilage_name IN ('documents:view', 'documents:review')
WHERE lower(r.role_name) IN ('super_admin', 'manager')
  AND NOT EXISTS (SELECT 1 FROM "MASTER_ROLE_PRIVILAGE" m WHERE m.role_id = r.id AND m.privilage_id = p.id);

COMMIT;

-- Check: the new columns exist, and what the queue will hold
SELECT status, count(*) AS documents FROM "USER_DOCUMENTS" WHERE is_active GROUP BY status ORDER BY status;
SELECT r.role_name, p.privilage_name
FROM "MASTER_ROLE_PRIVILAGE" m
JOIN "MASTER_ROLE" r ON r.id = m.role_id
JOIN "MASTER_PRIVILAGE" p ON p.id = m.privilage_id
WHERE p.privilage_name LIKE 'documents:%' ORDER BY 1, 2;

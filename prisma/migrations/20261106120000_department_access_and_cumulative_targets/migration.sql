BEGIN;
CREATE TYPE "TargetMetricMode" AS ENUM ('PERIODIC', 'CUMULATIVE_YTD', 'CUMULATIVE_DELTA');
ALTER TABLE "activities" ADD COLUMN "targetMetricMode" "TargetMetricMode" NOT NULL DEFAULT 'PERIODIC';

CREATE TABLE "user_department_access" (
  "userId" TEXT NOT NULL,
  "departmentId" TEXT NOT NULL,
  "canView" BOOLEAN NOT NULL DEFAULT true,
  "canCreate" BOOLEAN NOT NULL DEFAULT false,
  "canEdit" BOOLEAN NOT NULL DEFAULT false,
  "canDelete" BOOLEAN NOT NULL DEFAULT false,
  "canReview" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_department_access_pkey" PRIMARY KEY ("userId", "departmentId"),
  CONSTRAINT "user_department_access_user_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "user_department_access_department_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "user_department_access_view_required" CHECK ("canView" OR NOT ("canCreate" OR "canEdit" OR "canDelete" OR "canReview"))
);
CREATE INDEX "user_department_access_department_idx" ON "user_department_access"("departmentId");

-- Bootstrap existing accounts with explicit home and immediate-child grants.
-- Administration administrators retain their current reach as editable grants.
-- Deeper descendants receive no grant. Future hierarchy changes add no access.
INSERT INTO "user_department_access" ("userId", "departmentId", "canView", "canCreate", "canEdit", "canDelete", "canReview")
SELECT u.id, d.id, true,
  (u."departmentId" = d.id OR (u.role = 'ADMIN' AND lower(trim(home.name)) = 'administration')),
  (u."departmentId" = d.id OR (u.role = 'ADMIN' AND lower(trim(home.name)) = 'administration')),
  (u.role = 'ADMIN' AND (u."departmentId" = d.id OR lower(trim(home.name)) = 'administration')),
  (COALESCE(d."parentId" = u."departmentId", false) OR (u.role = 'ADMIN' AND lower(trim(home.name)) = 'administration'))
FROM "users" u
JOIN "departments" home ON home.id = u."departmentId"
JOIN "departments" d ON d.id = u."departmentId" OR d."parentId" = u."departmentId" OR (u.role = 'ADMIN' AND lower(trim(home.name)) = 'administration');
COMMIT;

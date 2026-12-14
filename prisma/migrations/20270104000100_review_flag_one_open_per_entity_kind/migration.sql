-- QA BUG-MGR-03 / BUG-MGR-04 / BUG-TL-04 (14 Dec 2026): a check that re-ran (the Aadhaar QR name
-- check, the duplicate-Aadhaar check, and any other flag-raising check) created a new open
-- ReviewFlag row every time it found the same problem on the same entity, instead of reusing the
-- one already open. The application fix (ReviewFlagService.raise) is now idempotent going forward;
-- this migration is purely additive data cleanup plus the index that makes it impossible to
-- regress:
--
-- 1. For any (kind, subjectType, subjectId) with more than one OPEN flag, keep only the oldest
--    open and close every later duplicate as "dismissed" with a system resolution, so no history
--    is deleted (a dismissed row stays in the table, exactly the dismiss path a person would use).
-- 2. A partial unique index then guarantees one open flag per (entity, flag kind) at the database
--    level, so a race between two parallel checks can never create two open rows either (the
--    service catches the resulting unique-violation and returns the existing row).
WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "kind", "subjectType", "subjectId"
      ORDER BY "raisedAt" ASC, "id" ASC
    ) AS rn
  FROM "ReviewFlag"
  WHERE "status" = 'open'
)
UPDATE "ReviewFlag"
SET
  "status" = 'dismissed',
  "resolution" = 'Closed automatically: a duplicate of another open flag about the same thing (QA BUG-MGR-03/04 cleanup, 14 Dec 2026).',
  "resolvedAt" = CURRENT_TIMESTAMP,
  "resolvedByStaffId" = NULL
WHERE "id" IN (SELECT "id" FROM ranked WHERE rn > 1);

CREATE UNIQUE INDEX "ReviewFlag_one_open_per_entity_kind"
  ON "ReviewFlag"("kind", "subjectType", "subjectId")
  WHERE "status" = 'open';

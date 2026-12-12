-- HR additions 2 (11 Dec 2026): the CEO applies the confirmed pay in one click after probation confirmation. Additive only.
ALTER TABLE "HrJoinerRequest" ADD COLUMN "confirmedPayAppliedAt" TIMESTAMP(3),
ADD COLUMN "confirmedPayAppliedMonth" TEXT;

-- Joiners whose confirmed pay was already set on the salary screen (before this one-click flow) are marked as applied,
-- so they never show as waiting. Data only, on the new columns; nothing existing is changed.
UPDATE "HrJoinerRequest" r
SET "confirmedPayAppliedAt" = s."createdAt", "confirmedPayAppliedMonth" = s."effectiveFromMonth"
FROM "StaffSalary" s
WHERE r."status" = 'login_created'
  AND r."confirmedPayAppliedAt" IS NULL
  AND r."staffId" = s."staffId"
  AND r."confirmedPaise" IS NOT NULL
  AND s."monthlyPaise" = r."confirmedPaise";

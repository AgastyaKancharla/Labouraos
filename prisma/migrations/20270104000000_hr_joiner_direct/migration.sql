-- HR onboards end to end (owner decision, 12 Dec 2026): the joiner request carries its boss and who set the pay.
-- Additive only: four nullable columns on the existing table. "HrJoinerRequest" already has row level security
-- (migration 20261229000000_hr_joiners); new columns inherit it, so nothing more is needed.

ALTER TABLE "HrJoinerRequest" ADD COLUMN "reportsToId" TEXT;
ALTER TABLE "HrJoinerRequest" ADD COLUMN "paySetByStaffId" TEXT;
ALTER TABLE "HrJoinerRequest" ADD COLUMN "paySetAt" TIMESTAMP(3);
ALTER TABLE "HrJoinerRequest" ADD COLUMN "ceoSeenAt" TIMESTAMP(3);

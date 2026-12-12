-- Menstrual leave (owner decision, 11 Dec 2026): one paid day a month for women staff who declared it.
-- Additive only: three nullable columns, no data change, no new table.
ALTER TABLE "PricingPolicy" ADD COLUMN "menstrualLeavePerMonth" INTEGER;
ALTER TABLE "StaffProfile" ADD COLUMN "menstrualLeaveDeclaredAt" TIMESTAMP(3);
ALTER TABLE "StaffProfile" ADD COLUMN "menstrualLeaveDeclaredBy" TEXT;

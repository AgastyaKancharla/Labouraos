-- Call agent lane (owner decision 12 Dec 2026): 'supply' or 'matchmaker'; NULL = no lane (sees every list, as before).
-- Additive: one nullable column, no rewrite of existing rows.
ALTER TABLE "Staff" ADD COLUMN "callLane" TEXT;
ALTER TABLE "Staff" ADD CONSTRAINT "Staff_callLane_check" CHECK ("callLane" IS NULL OR "callLane" IN ('supply', 'matchmaker'));

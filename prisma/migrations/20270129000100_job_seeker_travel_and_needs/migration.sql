-- Owner, 28 Dec 2026: a distance per work place, "anywhere in the city", and what he needs from the job. Additive only.
ALTER TABLE "JobSeeker" ADD COLUMN "preferredAreaKm" JSONB;
ALTER TABLE "JobSeeker" ADD COLUMN "anywhereInCity" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "JobSeeker" ADD COLUMN "jobNeeds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Trades added by agents from a form, waiting for the CEO to set their market pay.
ALTER TABLE "Trade" ADD COLUMN "addedByStaffId" TEXT;
ALTER TABLE "Trade" ADD COLUMN "payFloorSet" BOOLEAN NOT NULL DEFAULT true;

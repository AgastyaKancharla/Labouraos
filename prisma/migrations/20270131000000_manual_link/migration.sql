-- Owner, 28 Dec 2026: the manual "Link" button. Additive; MatchInterest already has row level security.
ALTER TABLE "MatchInterest"
ADD COLUMN "source" TEXT,
ADD COLUMN "linkedByStaffId" TEXT,
ADD COLUMN "linkedAt" TIMESTAMP(3);

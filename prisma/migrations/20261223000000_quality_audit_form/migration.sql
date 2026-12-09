-- Team Lead call audit form v2 (9 Dec 2026). Additive only: new optional columns on CallQualityScore
-- (old rows keep `checks` and `score`; formVersion null = the old six ticks) and one index for the per-agent call counts.

-- AlterTable
ALTER TABLE "CallQualityScore" ADD COLUMN     "answers" JSONB,
ADD COLUMN     "callType" TEXT,
ADD COLUMN     "coachingAction" TEXT,
ADD COLUMN     "criticalFails" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "criticalNotes" JSONB,
ADD COLUMN     "followUpOn" TIMESTAMP(3),
ADD COLUMN     "formVersion" INTEGER,
ADD COLUMN     "strengths" TEXT;

-- CreateIndex
CREATE INDEX "CallRecord_staffId_createdAt_idx" ON "CallRecord"("staffId", "createdAt");

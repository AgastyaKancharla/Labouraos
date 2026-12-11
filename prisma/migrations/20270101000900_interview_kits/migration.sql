-- HR additions 10 (11 Dec 2026): role-specific interview kits. Additive only: four new nullable columns and one partial unique index.

-- AlterTable
ALTER TABLE "HrCandidate" ADD COLUMN "track" TEXT;

-- AlterTable
ALTER TABLE "HrInterviewRound" ADD COLUMN "kitKey" TEXT,
ADD COLUMN "roundNo" INTEGER;

-- AlterTable
ALTER TABLE "StaffProfile" ADD COLUMN "callTrack" TEXT;

-- One live round per kit round number for a candidate (a round that ended in "hold" may be held again).
CREATE UNIQUE INDEX "HrInterviewRound_one_per_kit_round" ON "HrInterviewRound"("candidateId", "roundNo") WHERE "roundNo" IS NOT NULL AND ("result" IS NULL OR "result" <> 'hold');

-- Matchmaker desk (owner, 28 Dec 2026). Additive columns only; no new table, so no row level security change.
-- AlterTable
ALTER TABLE "Interview" ADD COLUMN     "businessOpinion" TEXT,
ADD COLUMN     "businessOpinionAt" TIMESTAMP(3),
ADD COLUMN     "businessOpinionNote" TEXT,
ADD COLUMN     "businessOpinionTicks" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "candidateArrivedSource" TEXT,
ADD COLUMN     "confirmedVia" TEXT,
ADD COLUMN     "matchInterestId" TEXT,
ADD COLUMN     "reminder2hSentAt" TIMESTAMP(3),
ADD COLUMN     "reminderEveSentAt" TIMESTAMP(3),
ADD COLUMN     "seekerOpinion" TEXT,
ADD COLUMN     "seekerOpinionAt" TIMESTAMP(3),
ADD COLUMN     "seekerOpinionNote" TEXT,
ADD COLUMN     "seekerOpinionTicks" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "unpaidBookingReason" TEXT;

-- AlterTable
ALTER TABLE "JobSeekerHit" ADD COLUMN     "noticeAt" TIMESTAMP(3),
ADD COLUMN     "noticeCallRecordId" TEXT,
ADD COLUMN     "noticeMessageLogId" TEXT,
ADD COLUMN     "noticeStatus" TEXT;

-- AlterTable
ALTER TABLE "MatchInterest" ADD COLUMN     "acceptsSalaryPaise" INTEGER,
ADD COLUMN     "businessAnswer" TEXT,
ADD COLUMN     "businessCallRecordId" TEXT,
ADD COLUMN     "businessSaidBy" TEXT,
ADD COLUMN     "canStartOn" DATE,
ADD COLUMN     "closedReason" TEXT,
ADD COLUMN     "maybeUntil" DATE,
ADD COLUMN     "seekerAnswer" TEXT,
ADD COLUMN     "seekerCallRecordId" TEXT,
ADD COLUMN     "seekerSaidBy" TEXT;

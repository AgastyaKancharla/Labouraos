-- Audit feedback to agents, foundation (9 Dec 2026 plan, PR 1).
-- Additive: new nullable/defaulted columns, four new tables, five nullable PricingPolicy settings, plus ONE approved
-- change to a unique rule (owner approved 9 Dec 2026): CallQualityScore.callRecordId was unique (one audit per call);
-- it becomes one audit per (call, person). No column is dropped or renamed and no row is changed except the
-- auditType backfill below.

-- DropIndex
DROP INDEX "CallQualityScore_callRecordId_key";

-- AlterTable
ALTER TABLE "CallQualityScore" ADD COLUMN     "acknowledgedAt" TIMESTAMP(3),
ADD COLUMN     "auditType" TEXT,
ADD COLUMN     "firstSeenAt" TIMESTAMP(3),
ADD COLUMN     "isRecheck" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "originalScore" INTEGER,
ADD COLUMN     "reviewStatus" TEXT,
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "sharedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "PricingPolicy" ADD COLUMN     "qualityAuditorAuditsPerAgentWeek" INTEGER,
ADD COLUMN     "qualityManagerAuditsPerAgentMonth" INTEGER,
ADD COLUMN     "qualityReviewFlagHours" INTEGER,
ADD COLUMN     "qualityThreadOpenDays" INTEGER,
ADD COLUMN     "qualityTlAuditsPerAgentWeek" INTEGER;

-- AlterTable
ALTER TABLE "StaffCoachingNote" ADD COLUMN     "callQualityScoreId" TEXT;

-- CreateTable
CREATE TABLE "CallQualityRevision" (
    "id" TEXT NOT NULL,
    "callQualityScoreId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "answers" JSONB,
    "criticalFails" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "criticalNotes" JSONB,
    "score" INTEGER NOT NULL,
    "changedByStaffId" TEXT NOT NULL,
    "changedByRole" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'edit',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CallQualityRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallQualityReview" (
    "id" TEXT NOT NULL,
    "callQualityScoreId" TEXT NOT NULL,
    "agentStaffId" TEXT NOT NULL,
    "teamLeadStaffId" TEXT,
    "auditorStaffId" TEXT NOT NULL,
    "deciderStaffId" TEXT,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "auditorDecision" TEXT,
    "auditorReason" TEXT,
    "auditorDecidedAt" TIMESTAMP(3),
    "teamLeadAgrees" BOOLEAN,
    "escalatedAt" TIMESTAMP(3),
    "escalatedByStaffId" TEXT,
    "managerStaffId" TEXT,
    "managerDecision" TEXT,
    "managerReason" TEXT,
    "managerDecidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallQualityReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallQualityAuditMessage" (
    "id" TEXT NOT NULL,
    "callQualityScoreId" TEXT NOT NULL,
    "authorStaffId" TEXT NOT NULL,
    "authorRole" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'message',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CallQualityAuditMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallQualityThreadRead" (
    "id" TEXT NOT NULL,
    "callQualityScoreId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "lastReadAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallQualityThreadRead_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CallQualityRevision_callQualityScoreId_revision_key" ON "CallQualityRevision"("callQualityScoreId", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "CallQualityReview_callQualityScoreId_key" ON "CallQualityReview"("callQualityScoreId");

-- CreateIndex
CREATE INDEX "CallQualityReview_agentStaffId_idx" ON "CallQualityReview"("agentStaffId");

-- CreateIndex
CREATE INDEX "CallQualityReview_auditorStaffId_status_idx" ON "CallQualityReview"("auditorStaffId", "status");

-- CreateIndex
CREATE INDEX "CallQualityReview_teamLeadStaffId_status_idx" ON "CallQualityReview"("teamLeadStaffId", "status");

-- CreateIndex
CREATE INDEX "CallQualityAuditMessage_callQualityScoreId_createdAt_idx" ON "CallQualityAuditMessage"("callQualityScoreId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CallQualityThreadRead_callQualityScoreId_staffId_key" ON "CallQualityThreadRead"("callQualityScoreId", "staffId");

-- CreateIndex
CREATE INDEX "CallQualityScore_callRecordId_idx" ON "CallQualityScore"("callRecordId");

-- CreateIndex
CREATE UNIQUE INDEX "CallQualityScore_callRecordId_scoredByStaffId_key" ON "CallQualityScore"("callRecordId", "scoredByStaffId");

-- CreateIndex
CREATE INDEX "StaffCoachingNote_callQualityScoreId_idx" ON "StaffCoachingNote"("callQualityScoreId");

-- AddForeignKey
ALTER TABLE "CallQualityRevision" ADD CONSTRAINT "CallQualityRevision_callQualityScoreId_fkey" FOREIGN KEY ("callQualityScoreId") REFERENCES "CallQualityScore"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallQualityReview" ADD CONSTRAINT "CallQualityReview_callQualityScoreId_fkey" FOREIGN KEY ("callQualityScoreId") REFERENCES "CallQualityScore"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallQualityAuditMessage" ADD CONSTRAINT "CallQualityAuditMessage_callQualityScoreId_fkey" FOREIGN KEY ("callQualityScoreId") REFERENCES "CallQualityScore"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallQualityThreadRead" ADD CONSTRAINT "CallQualityThreadRead_callQualityScoreId_fkey" FOREIGN KEY ("callQualityScoreId") REFERENCES "CallQualityScore"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row level security on every new table (no policies: Supabase's REST API exposes nothing, Prisma keeps full access).
ALTER TABLE "CallQualityRevision" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CallQualityReview" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CallQualityAuditMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CallQualityThreadRead" ENABLE ROW LEVEL SECURITY;

-- Backfill: the kind of each existing audit, from its auditor's role today (new audits store it when saved).
UPDATE "CallQualityScore" AS q
SET "auditType" = s."role"
FROM "Staff" AS s
WHERE s."id" = q."scoredByStaffId"
  AND s."role" IN ('team_lead', 'manager', 'ceo', 'quality_auditor')
  AND q."auditType" IS NULL;

-- The same ranges the Settings screen enforces (null = the default in code).
ALTER TABLE "PricingPolicy"
  ADD CONSTRAINT "PricingPolicy_qualityReviewFlagHours_range" CHECK ("qualityReviewFlagHours" IS NULL OR "qualityReviewFlagHours" BETWEEN 1 AND 720),
  ADD CONSTRAINT "PricingPolicy_qualityThreadOpenDays_range" CHECK ("qualityThreadOpenDays" IS NULL OR "qualityThreadOpenDays" BETWEEN 1 AND 90),
  ADD CONSTRAINT "PricingPolicy_qualityTlAuditsPerAgentWeek_range" CHECK ("qualityTlAuditsPerAgentWeek" IS NULL OR "qualityTlAuditsPerAgentWeek" BETWEEN 0 AND 50),
  ADD CONSTRAINT "PricingPolicy_qualityAuditorAuditsPerAgentWeek_range" CHECK ("qualityAuditorAuditsPerAgentWeek" IS NULL OR "qualityAuditorAuditsPerAgentWeek" BETWEEN 0 AND 50),
  ADD CONSTRAINT "PricingPolicy_qualityManagerAuditsPerAgentMonth_range" CHECK ("qualityManagerAuditsPerAgentMonth" IS NULL OR "qualityManagerAuditsPerAgentMonth" BETWEEN 0 AND 50);

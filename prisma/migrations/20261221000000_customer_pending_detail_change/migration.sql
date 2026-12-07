-- 7 Dec 2026 (owner): "Change of details" in the Laboura app. A job seeker's or partner's name, date of
-- birth or gender that does not match the ID check waits here for the Laboura team. New table only.
CREATE TABLE "CustomerPendingDetailChange" (
    "id" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "profileId" TEXT,
    "accountId" TEXT,
    "field" TEXT NOT NULL,
    "requestedValue" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "requestedAt" TIMESTAMP(3) NOT NULL,
    "decidedAt" TIMESTAMP(3),
    "decidedByStaffId" TEXT,
    "decisionReason" TEXT,
    "callbackRequestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomerPendingDetailChange_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CustomerPendingDetailChange_subjectType_subjectId_status_idx" ON "CustomerPendingDetailChange"("subjectType", "subjectId", "status");
CREATE INDEX "CustomerPendingDetailChange_status_requestedAt_idx" ON "CustomerPendingDetailChange"("status", "requestedAt");
-- One pending change per person and field (SQL only; Prisma cannot express a partial unique index).
CREATE UNIQUE INDEX "CustomerPendingDetailChange_one_pending_key" ON "CustomerPendingDetailChange"("subjectType", "subjectId", "field") WHERE "status" = 'pending';
-- Supabase's Data API exposes nothing (row-level-security.spec.ts).
ALTER TABLE "CustomerPendingDetailChange" ENABLE ROW LEVEL SECURITY;

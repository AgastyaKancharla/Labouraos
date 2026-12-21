-- Owner, 21 Dec 2026: one history table for the result of every call, missed call, chat round and partner lead.
-- Additive only: a new table, nothing dropped or renamed. The phone is a keyed hash, never the number.

CREATE TABLE "ContactOutcome" (
    "id" TEXT NOT NULL,
    "phoneHash" TEXT,
    "subjectType" TEXT,
    "subjectId" TEXT,
    "channel" TEXT NOT NULL,
    "source" TEXT,
    "conversationId" TEXT,
    "callRecordId" TEXT,
    "callbackTaskId" TEXT,
    "staffId" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "reasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "note" TEXT,
    "followUpAt" TIMESTAMP(3),
    "followUpMonth" TEXT,
    "round" INTEGER NOT NULL DEFAULT 1,
    "openedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "futureMessageAt" TIMESTAMP(3),
    "futureMessageStatus" TEXT,
    "correctedAt" TIMESTAMP(3),
    "correctedByStaffId" TEXT,
    "correctionReason" TEXT,
    "previous" JSONB,

    CONSTRAINT "ContactOutcome_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ContactOutcome_callRecordId_key" ON "ContactOutcome"("callRecordId");
CREATE UNIQUE INDEX "ContactOutcome_conversationId_round_key" ON "ContactOutcome"("conversationId", "round");
CREATE INDEX "ContactOutcome_staffId_createdAt_idx" ON "ContactOutcome"("staffId", "createdAt");
CREATE INDEX "ContactOutcome_channel_createdAt_idx" ON "ContactOutcome"("channel", "createdAt");
CREATE INDEX "ContactOutcome_phoneHash_idx" ON "ContactOutcome"("phoneHash");
CREATE INDEX "ContactOutcome_subjectType_subjectId_idx" ON "ContactOutcome"("subjectType", "subjectId");
CREATE INDEX "ContactOutcome_createdAt_idx" ON "ContactOutcome"("createdAt");
ALTER TABLE "ContactOutcome" ENABLE ROW LEVEL SECURITY;

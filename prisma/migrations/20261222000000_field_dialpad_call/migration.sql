-- 8 Dec 2026 (owner): a field agent calls from the phone's own dial pad and then says how it went.
-- New table only; nothing here can create a hit.
CREATE TABLE "FieldDialpadCall" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "jobSeekerId" TEXT NOT NULL,
    "vacancyId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "madeCall" BOOLEAN,
    "outcome" TEXT,
    "note" TEXT,
    "resultAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FieldDialpadCall_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FieldDialpadCall_staffId_startedAt_idx" ON "FieldDialpadCall"("staffId", "startedAt");
CREATE INDEX "FieldDialpadCall_jobSeekerId_idx" ON "FieldDialpadCall"("jobSeekerId");
-- Supabase's Data API exposes nothing (row-level-security.spec.ts).
ALTER TABLE "FieldDialpadCall" ENABLE ROW LEVEL SECURITY;

-- "Ask to delete" (owner, 26 Dec 2026): a call agent, field agent or Team Lead asks the CEO to delete a job seeker's or a
-- business's profile, with a reason; the CEO approves or declines on C-Privacy. Additive only: one new table, no existing
-- table or row is changed. It holds codes and a short reason, never a name or a phone number.
CREATE TABLE "ProfileDeletionRequest" (
    "id" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "subjectCode" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "requestedByStaffId" TEXT NOT NULL,
    "requestedByRole" TEXT NOT NULL,
    "decidedByStaffId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProfileDeletionRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProfileDeletionRequest_status_createdAt_idx" ON "ProfileDeletionRequest"("status", "createdAt");
CREATE INDEX "ProfileDeletionRequest_subjectType_subjectId_idx" ON "ProfileDeletionRequest"("subjectType", "subjectId");

-- One open request per profile: asking twice cannot fill the CEO's queue.
CREATE UNIQUE INDEX "ProfileDeletionRequest_one_open_per_profile" ON "ProfileDeletionRequest"("subjectType", "subjectId") WHERE "status" = 'open';

-- Row level security, like every other table (row-level-security.spec.ts).
ALTER TABLE "ProfileDeletionRequest" ENABLE ROW LEVEL SECURITY;

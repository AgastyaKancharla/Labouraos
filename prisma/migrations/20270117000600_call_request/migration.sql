-- Owner, 22 Dec 2026: "Ask call team to ring" on a chat. A new table only (additive): one open request per chat,
-- at the top of the call agents' pile until an answered call reaches the person. Not a missed call (CallbackTask is untouched).
CREATE TABLE "CallRequest" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "subjectType" TEXT,
    "subjectId" TEXT,
    "note" TEXT NOT NULL,
    "requestedByStaffId" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'open',
    "reachedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CallRequest_status_requestedAt_idx" ON "CallRequest"("status", "requestedAt");
CREATE INDEX "CallRequest_conversationId_status_idx" ON "CallRequest"("conversationId", "status");

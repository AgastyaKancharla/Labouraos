-- One row per phone number: what we owe that person (overnight build, 21 Dec 2026). Shadow table, filled from existing tables. Additive only.
CREATE TABLE "InboxItem" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "subjectType" TEXT,
    "subjectId" TEXT,
    "conversationId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'unsure',
    "state" TEXT NOT NULL DEFAULT 'new',
    "doneReason" TEXT,
    "needsReply" BOOLEAN NOT NULL DEFAULT false,
    "needsCall" BOOLEAN NOT NULL DEFAULT false,
    "waitingSince" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3),
    "priority" INTEGER NOT NULL DEFAULT 50,
    "ownerStaffId" TEXT,
    "ownerSince" TIMESTAMP(3),
    "ownerReason" TEXT,
    "ownerConflict" BOOLEAN NOT NULL DEFAULT false,
    "lastHandledByStaffId" TEXT,
    "missedRings" INTEGER NOT NULL DEFAULT 0,
    "callTries" INTEGER NOT NULL DEFAULT 0,
    "answeredOnWhatsAppAt" TIMESTAMP(3),
    "lastInboundAt" TIMESTAMP(3),
    "lastOutboundAt" TIMESTAMP(3),
    "lastEventAt" TIMESTAMP(3),
    "lastEventKind" TEXT,
    "ackStatus" TEXT,
    "ackErrorCode" TEXT,
    "projectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InboxItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "InboxItem_phone_key" ON "InboxItem"("phone");
CREATE UNIQUE INDEX "InboxItem_conversationId_key" ON "InboxItem"("conversationId");
CREATE INDEX "InboxItem_ownerStaffId_state_priority_waitingSince_idx" ON "InboxItem"("ownerStaffId", "state", "priority", "waitingSince");
CREATE INDEX "InboxItem_state_ownerStaffId_priority_waitingSince_idx" ON "InboxItem"("state", "ownerStaffId", "priority", "waitingSince");
CREATE INDEX "InboxItem_subjectType_subjectId_idx" ON "InboxItem"("subjectType", "subjectId");
CREATE INDEX "InboxItem_lastEventAt_idx" ON "InboxItem"("lastEventAt");
ALTER TABLE "InboxItem" ADD CONSTRAINT "InboxItem_state_check" CHECK ("state" IN ('new', 'waiting_us', 'tried', 'waiting_them', 'call_back', 'done'));
ALTER TABLE "InboxItem" ADD CONSTRAINT "InboxItem_kind_check" CHECK ("kind" IN ('job', 'staff', 'unsure'));
ALTER TABLE "InboxItem" ENABLE ROW LEVEL SECURITY;

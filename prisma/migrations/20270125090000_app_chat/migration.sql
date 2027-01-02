-- Owner, 27 Dec 2026: the Contact page of the Laboura app (written answers, an assistant, live chat with the team).
-- Two new tables; nothing that exists is changed. Chats go with the account when it is deleted.
CREATE TABLE "AppChat" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "profileId" TEXT,
    "kind" TEXT,
    "status" TEXT NOT NULL DEFAULT 'assistant',
    "assignedStaffId" TEXT,
    "assistantAgreedAt" TIMESTAMP(3),
    "topic" TEXT,
    "handoverReason" TEXT,
    "summary" TEXT,
    "waitingSince" TIMESTAMP(3),
    "firstStaffReplyAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closedBy" TEXT,
    "customerReadAt" TIMESTAMP(3),
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AppChat_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "AppChatMessage" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "staffId" TEXT,
    "text" TEXT NOT NULL,
    "reportedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AppChatMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AppChat_status_waitingSince_idx" ON "AppChat"("status", "waitingSince");
CREATE INDEX "AppChat_accountId_createdAt_idx" ON "AppChat"("accountId", "createdAt");
CREATE INDEX "AppChat_assignedStaffId_status_idx" ON "AppChat"("assignedStaffId", "status");
CREATE INDEX "AppChat_createdAt_idx" ON "AppChat"("createdAt");
-- One open chat per account.
CREATE UNIQUE INDEX "AppChat_one_open_per_account" ON "AppChat"("accountId") WHERE "status" <> 'closed';
CREATE INDEX "AppChatMessage_chatId_createdAt_idx" ON "AppChatMessage"("chatId", "createdAt");
CREATE INDEX "AppChatMessage_reportedAt_idx" ON "AppChatMessage"("reportedAt");
ALTER TABLE "AppChat" ADD CONSTRAINT "AppChat_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "CustomerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AppChat" ADD CONSTRAINT "AppChat_assignedStaffId_fkey" FOREIGN KEY ("assignedStaffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AppChatMessage" ADD CONSTRAINT "AppChatMessage_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "AppChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AppChatMessage" ADD CONSTRAINT "AppChatMessage_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Like every other table: no access through the public data API (RLS on, no policy).
ALTER TABLE "AppChat" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AppChatMessage" ENABLE ROW LEVEL SECURITY;

-- In-app live chat with a button bot first (owner, 21 Dec 2026; docs/plans/app-chat-2026-12-21.md).
-- Additive only: two new tables, nothing dropped or renamed.

CREATE TABLE "AppChatConversation" (
    "id" TEXT NOT NULL,
    "customerAccountId" TEXT NOT NULL,
    "profileKind" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "profileCode" TEXT,
    "language" TEXT NOT NULL DEFAULT 'en',
    "status" TEXT NOT NULL DEFAULT 'bot',
    "handoffTopic" TEXT,
    "handoffAt" TIMESTAMP(3),
    "waitingSince" TIMESTAMP(3),
    "assignedStaffId" TEXT,
    "assignedAt" TIMESTAMP(3),
    "lastCustomerAt" TIMESTAMP(3),
    "lastAgentAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closedByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppChatConversation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AppChatMessage" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "staffId" TEXT,
    "body" TEXT,
    "textKey" TEXT,
    "params" JSONB,
    "englishText" TEXT,
    "buttons" JSONB,
    "tappedButtonId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppChatMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AppChatConversation_customerAccountId_profileId_status_idx" ON "AppChatConversation"("customerAccountId", "profileId", "status");
CREATE INDEX "AppChatConversation_status_waitingSince_idx" ON "AppChatConversation"("status", "waitingSince");
CREATE INDEX "AppChatConversation_assignedStaffId_status_idx" ON "AppChatConversation"("assignedStaffId", "status");
CREATE INDEX "AppChatMessage_conversationId_createdAt_idx" ON "AppChatMessage"("conversationId", "createdAt");

-- One open (not closed) conversation per account and profile: a second start, or two taps at once, cannot make two.
CREATE UNIQUE INDEX "AppChatConversation_one_open_per_profile" ON "AppChatConversation"("customerAccountId", "profileId") WHERE "status" <> 'closed';

ALTER TABLE "AppChatMessage" ADD CONSTRAINT "AppChatMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AppChatConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AppChatConversation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AppChatMessage" ENABLE ROW LEVEL SECURITY;

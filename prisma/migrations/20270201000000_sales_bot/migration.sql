-- Owner, 28 Dec 2026: the WhatsApp sales bot (its side of a chat, and what each answer cost). Additive only.
-- CreateTable
CREATE TABLE "SalesBotChat" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "side" TEXT NOT NULL DEFAULT 'unknown',
    "askGroup" TEXT,
    "details" JSONB,
    "test" BOOLEAN NOT NULL DEFAULT false,
    "dueAt" TIMESTAMP(3),
    "workingUntil" TIMESTAMP(3),
    "needsCare" BOOLEAN NOT NULL DEFAULT false,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "followUps" INTEGER NOT NULL DEFAULT 0,
    "lastBotAt" TIMESTAMP(3),
    "termsToldAt" TIMESTAMP(3),
    "linkKind" TEXT,
    "linkSentAt" TIMESTAMP(3),
    "linksSent" INTEGER NOT NULL DEFAULT 0,
    "handoverReason" TEXT,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalesBotChat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesBotCall" (
    "id" TEXT NOT NULL,
    "chatId" TEXT,
    "model" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL,
    "cacheWriteTokens" INTEGER NOT NULL,
    "cacheReadTokens" INTEGER NOT NULL,
    "outputTokens" INTEGER NOT NULL,
    "costMicros" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesBotCall_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SalesBotChat_conversationId_key" ON "SalesBotChat"("conversationId");

-- CreateIndex
CREATE INDEX "SalesBotChat_status_dueAt_idx" ON "SalesBotChat"("status", "dueAt");

-- CreateIndex
CREATE INDEX "SalesBotChat_status_lastBotAt_idx" ON "SalesBotChat"("status", "lastBotAt");

-- CreateIndex
CREATE INDEX "SalesBotChat_createdAt_idx" ON "SalesBotChat"("createdAt");

-- CreateIndex
CREATE INDEX "SalesBotCall_createdAt_idx" ON "SalesBotCall"("createdAt");

-- CreateIndex
CREATE INDEX "SalesBotCall_chatId_idx" ON "SalesBotCall"("chatId");

-- AddForeignKey
ALTER TABLE "SalesBotChat" ADD CONSTRAINT "SalesBotChat_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "WhatsAppConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesBotCall" ADD CONSTRAINT "SalesBotCall_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "SalesBotChat"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "SalesBotChat" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "SalesBotCall" ENABLE ROW LEVEL SECURITY;

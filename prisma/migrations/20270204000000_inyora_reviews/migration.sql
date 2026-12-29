-- Owner, 29 Dec 2026: Inyora reads her own finished chats and says why people did not register and what she did wrong. Additive only.
-- CreateTable
CREATE TABLE "SalesBotReview" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "wanted" TEXT,
    "reasonNotRegistered" TEXT NOT NULL DEFAULT 'none',
    "doubts" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "mistakes" JSONB NOT NULL DEFAULT '[]',
    "mood" TEXT NOT NULL DEFAULT 'neutral',
    "summary" TEXT,
    "suggestion" TEXT,
    "lastMessageAt" TIMESTAMP(3) NOT NULL,
    "model" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalesBotReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SalesBotReview_chatId_key" ON "SalesBotReview"("chatId");

-- AddForeignKey
ALTER TABLE "SalesBotReview" ADD CONSTRAINT "SalesBotReview_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "SalesBotChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SalesBotReview" ENABLE ROW LEVEL SECURITY;

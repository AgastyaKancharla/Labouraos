-- Owner, 31 Dec 2026: Inyora learns from every set of her chats by herself. Each row is one set of short lessons she adds to her script. Additive only.
-- CreateTable
CREATE TABLE "SalesBotLessonSet" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "lessons" JSONB NOT NULL DEFAULT '[]',
    "dropped" JSONB NOT NULL DEFAULT '[]',
    "chatsRead" INTEGER NOT NULL DEFAULT 0,
    "result" JSONB,
    "endReason" TEXT,
    "model" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesBotLessonSet_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SalesBotLessonSet_version_key" ON "SalesBotLessonSet"("version");

ALTER TABLE "SalesBotLessonSet" ENABLE ROW LEVEL SECURITY;

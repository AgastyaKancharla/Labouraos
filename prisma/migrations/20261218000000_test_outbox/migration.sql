-- Test outbox (4 Dec 2026): messages the pretend WhatsApp / SMS sender "sent" on the test setup,
-- with their variables (links), for the CEO's "Test messages" screen. Never written on a live system.
CREATE TABLE "TestOutboxMessage" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "recipientLast4" TEXT,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "subjectCode" TEXT,
    "relatedType" TEXT,
    "relatedId" TEXT,
    "relatedCode" TEXT,
    "variables" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestOutboxMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TestOutboxMessage_createdAt_idx" ON "TestOutboxMessage"("createdAt");
CREATE INDEX "TestOutboxMessage_template_createdAt_idx" ON "TestOutboxMessage"("template", "createdAt");

ALTER TABLE "TestOutboxMessage" ENABLE ROW LEVEL SECURITY;

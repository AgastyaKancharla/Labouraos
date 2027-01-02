-- Owner, 28 Dec 2026: each ring of an agent's phone, so CEO Home can show "Rang her" and "She missed". Additive only.
CREATE TABLE "AgentRing" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "providerCallId" TEXT NOT NULL,
    "customerPhoneHash" TEXT,
    "rangAt" TIMESTAMP(3) NOT NULL,
    "answeredAt" TIMESTAMP(3),
    "outcome" TEXT NOT NULL DEFAULT 'unknown',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentRing_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AgentRing_providerCallId_staffId_key" ON "AgentRing"("providerCallId", "staffId");
CREATE INDEX "AgentRing_staffId_rangAt_idx" ON "AgentRing"("staffId", "rangAt");
CREATE INDEX "AgentRing_providerCallId_idx" ON "AgentRing"("providerCallId");
CREATE INDEX "AgentRing_customerPhoneHash_rangAt_idx" ON "AgentRing"("customerPhoneHash", "rangAt");
CREATE INDEX "AgentRing_rangAt_idx" ON "AgentRing"("rangAt");

ALTER TABLE "AgentRing" ADD CONSTRAINT "AgentRing_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AgentRing" ENABLE ROW LEVEL SECURITY;

-- 28 Dec 2026: the shape (no numbers, no payload) of the last live events TeleCMI sent. Additive only.
CREATE TABLE "TeleCmiLiveEventShape" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "keys" TEXT[],
    "type" TEXT,
    "statusWord" TEXT,
    "direction" TEXT,
    "leg" TEXT,
    "hasTeam" BOOLEAN NOT NULL,
    "callerPresent" BOOLEAN NOT NULL,
    "agentField" TEXT,
    "agentId" TEXT,
    "appIdMatch" BOOLEAN NOT NULL,
    "result" TEXT NOT NULL,

    CONSTRAINT "TeleCmiLiveEventShape_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TeleCmiLiveEventShape_createdAt_idx" ON "TeleCmiLiveEventShape"("createdAt");

ALTER TABLE "TeleCmiLiveEventShape" ENABLE ROW LEVEL SECURITY;

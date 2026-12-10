-- HR wave 4: hiring pipeline (additive only: three new tables).

CREATE TABLE "HrOpening" (
    "id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "teamLeadId" TEXT,
    "headcount" INTEGER NOT NULL,
    "neededBy" DATE,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "salaryMinPaise" INTEGER,
    "salaryMaxPaise" INTEGER,
    "requestedByStaffId" TEXT NOT NULL,
    "approvedByStaffId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HrOpening_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrCandidate" (
    "id" TEXT NOT NULL,
    "openingId" TEXT,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "referredByStaffId" TEXT,
    "phoneEnc" TEXT,
    "phoneLast4" TEXT,
    "stage" TEXT NOT NULL DEFAULT 'applied',
    "reasonCategory" TEXT,
    "consentAt" TIMESTAMP(3),
    "consentVersion" TEXT,
    "deleteAfter" DATE,
    "joinedStaffId" TEXT,
    "createdByStaffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HrCandidate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrInterviewRound" (
    "id" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "interviewerStaffId" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "result" TEXT,
    "scores" JSONB,
    "reasonCategory" TEXT,
    "note" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdByStaffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HrInterviewRound_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "HrOpening_status_idx" ON "HrOpening"("status");
CREATE INDEX "HrCandidate_stage_idx" ON "HrCandidate"("stage");
CREATE INDEX "HrCandidate_openingId_idx" ON "HrCandidate"("openingId");
CREATE INDEX "HrInterviewRound_candidateId_idx" ON "HrInterviewRound"("candidateId");
CREATE INDEX "HrInterviewRound_interviewerStaffId_idx" ON "HrInterviewRound"("interviewerStaffId");

ALTER TABLE "HrInterviewRound" ADD CONSTRAINT "HrInterviewRound_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "HrCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row level security (same as every other table; the app connects as its own role)
ALTER TABLE "HrOpening" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrCandidate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrInterviewRound" ENABLE ROW LEVEL SECURITY;

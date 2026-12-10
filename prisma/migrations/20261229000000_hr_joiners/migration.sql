-- HR "Create login": a joiner request that HR raises, the CEO approves with the pay, and HR turns into a login.
-- Additive only: one new table.

CREATE TABLE "HrJoinerRequest" (
    "id" TEXT NOT NULL,
    "candidateId" TEXT,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "teamLeadId" TEXT,
    "email" TEXT,
    "joinedOn" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "probationPaise" INTEGER,
    "confirmedPaise" INTEGER,
    "requestedByStaffId" TEXT NOT NULL,
    "decidedByStaffId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "staffId" TEXT,
    "loginCreatedByStaffId" TEXT,
    "loginCreatedAt" TIMESTAMP(3),
    "paySet" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HrJoinerRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "HrJoinerRequest_status_idx" ON "HrJoinerRequest"("status");
CREATE INDEX "HrJoinerRequest_candidateId_idx" ON "HrJoinerRequest"("candidateId");

-- Row level security (same as every other table; the app connects as its own role)
ALTER TABLE "HrJoinerRequest" ENABLE ROW LEVEL SECURITY;

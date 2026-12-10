-- HR cases (plan PR 25-26), additive only: one nullable-default column on "Staff" and three new tables.

-- AlterTable
ALTER TABLE "Staff" ADD COLUMN "poshCommittee" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "StaffDisciplinaryCase" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "raisedByStaffId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'show_cause',
    "showCauseIssuedAt" TIMESTAMP(3) NOT NULL,
    "replyDueAt" TIMESTAMP(3) NOT NULL,
    "replyAt" TIMESTAMP(3),
    "replySummary" TEXT,
    "hearingAt" TIMESTAMP(3),
    "hearingByStaffId" TEXT,
    "decision" TEXT,
    "decidedByStaffId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "appealAt" TIMESTAMP(3),
    "appealDecision" TEXT,
    "appealDecidedByStaffId" TEXT,
    "appealDecidedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffDisciplinaryCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffGrievance" (
    "id" TEXT NOT NULL,
    "raisedByStaffId" TEXT NOT NULL,
    "aboutStaffId" TEXT,
    "category" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "ownerStaffId" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "outcome" TEXT,
    "outcomeNote" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdByStaffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffGrievance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PoshCase" (
    "id" TEXT NOT NULL,
    "complainantStaffId" TEXT NOT NULL,
    "respondentStaffId" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "inquiryDueAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'received',
    "outcome" TEXT,
    "concludedAt" TIMESTAMP(3),
    "createdByStaffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PoshCase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StaffDisciplinaryCase_staffId_idx" ON "StaffDisciplinaryCase"("staffId");
CREATE INDEX "StaffDisciplinaryCase_status_idx" ON "StaffDisciplinaryCase"("status");
CREATE INDEX "StaffGrievance_ownerStaffId_status_idx" ON "StaffGrievance"("ownerStaffId", "status");
CREATE INDEX "StaffGrievance_aboutStaffId_idx" ON "StaffGrievance"("aboutStaffId");
CREATE INDEX "StaffGrievance_raisedByStaffId_idx" ON "StaffGrievance"("raisedByStaffId");
CREATE INDEX "PoshCase_status_idx" ON "PoshCase"("status");
CREATE INDEX "PoshCase_complainantStaffId_idx" ON "PoshCase"("complainantStaffId");
CREATE INDEX "PoshCase_respondentStaffId_idx" ON "PoshCase"("respondentStaffId");

-- Row level security (same as every other table; the app connects as its own role)
ALTER TABLE "StaffDisciplinaryCase" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StaffGrievance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PoshCase" ENABLE ROW LEVEL SECURITY;

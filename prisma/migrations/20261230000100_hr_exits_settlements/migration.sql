-- HR wave 4: exits and full and final settlement (additive only: three new tables).

-- CreateTable
CREATE TABLE "StaffExit" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "reasonCategory" TEXT NOT NULL,
    "resignedOn" DATE,
    "noticeDays" INTEGER NOT NULL,
    "lastWorkingDay" DATE NOT NULL,
    "noticeOutcome" TEXT NOT NULL DEFAULT 'served',
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "interview" JSONB,
    "rehireMark" TEXT,
    "settledOn" DATE,
    "closedOn" DATE,
    "createdByStaffId" TEXT NOT NULL,
    "closedByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffExit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffSettlement" (
    "id" TEXT NOT NULL,
    "exitId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "salaryMonth" TEXT,
    "lines" JSONB NOT NULL,
    "earningsPaise" INTEGER NOT NULL,
    "deductionsPaise" INTEGER NOT NULL,
    "netPaise" INTEGER NOT NULL,
    "dueOn" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "preparedByStaffId" TEXT NOT NULL,
    "preparedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedByStaffId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "paidByStaffId" TEXT,
    "paidOn" DATE,
    "paidRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SettlementSetting" (
    "id" TEXT NOT NULL DEFAULT 'company',
    "gratuityQualifyingYears" INTEGER NOT NULL DEFAULT 5,
    "leavePayEnabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SettlementSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StaffExit_staffId_idx" ON "StaffExit"("staffId");

-- CreateIndex
CREATE INDEX "StaffExit_status_idx" ON "StaffExit"("status");

-- One open exit per person (the partial index Prisma cannot write in the schema).
CREATE UNIQUE INDEX "StaffExit_one_open_per_staff" ON "StaffExit"("staffId") WHERE "status" <> 'closed';

-- CreateIndex
CREATE UNIQUE INDEX "StaffSettlement_exitId_key" ON "StaffSettlement"("exitId");

-- CreateIndex
CREATE INDEX "StaffSettlement_staffId_idx" ON "StaffSettlement"("staffId");

-- CreateIndex
CREATE INDEX "StaffSettlement_status_idx" ON "StaffSettlement"("status");

-- CreateIndex
CREATE INDEX "StaffSettlement_salaryMonth_idx" ON "StaffSettlement"("salaryMonth");

-- AddForeignKey
ALTER TABLE "StaffSettlement" ADD CONSTRAINT "StaffSettlement_exitId_fkey" FOREIGN KEY ("exitId") REFERENCES "StaffExit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row level security (same as every other table; the app connects as its own role)
ALTER TABLE "StaffExit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StaffSettlement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SettlementSetting" ENABLE ROW LEVEL SECURITY;

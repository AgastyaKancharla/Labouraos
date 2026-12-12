-- HR additions 8 (11 Dec 2026): group accident insurance. Two new tables; nothing existing changes.
CREATE TABLE "GroupInsurancePolicy" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'group_personal_accident',
    "insurer" TEXT NOT NULL,
    "policyNumberEnc" TEXT NOT NULL,
    "policyNumberLast4" TEXT NOT NULL,
    "sumInsuredPaise" INTEGER NOT NULL,
    "startsOn" DATE NOT NULL,
    "renewsOn" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "note" TEXT,
    "createdByStaffId" TEXT NOT NULL,
    "updatedByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GroupInsurancePolicy_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StaffInsuranceMember" (
    "id" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "memberRefEnc" TEXT,
    "memberRefLast4" TEXT,
    "nomineeNameEnc" TEXT,
    "coveredFrom" DATE NOT NULL,
    "coveredTo" DATE,
    "createdByStaffId" TEXT NOT NULL,
    "updatedByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffInsuranceMember_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "GroupInsurancePolicy_status_renewsOn_idx" ON "GroupInsurancePolicy"("status", "renewsOn");
CREATE UNIQUE INDEX "StaffInsuranceMember_policyId_staffId_key" ON "StaffInsuranceMember"("policyId", "staffId");
CREATE INDEX "StaffInsuranceMember_staffId_idx" ON "StaffInsuranceMember"("staffId");

ALTER TABLE "StaffInsuranceMember" ADD CONSTRAINT "StaffInsuranceMember_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "GroupInsurancePolicy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row level security (same as every other table)
ALTER TABLE "GroupInsurancePolicy" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StaffInsuranceMember" ENABLE ROW LEVEL SECURITY;

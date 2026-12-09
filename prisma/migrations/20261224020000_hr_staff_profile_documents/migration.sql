-- HR wave 1d: staff profile and joining-file records (additive only: two new tables).

-- CreateTable
CREATE TABLE "StaffProfile" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "legalName" TEXT,
    "dateOfBirth" DATE,
    "designation" TEXT,
    "employmentType" TEXT,
    "probationEndsOn" DATE,
    "confirmedOn" DATE,
    "noticeDays" INTEGER,
    "uan" TEXT,
    "uanKycDone" BOOLEAN NOT NULL DEFAULT false,
    "esiNumber" TEXT,
    "esiRegisteredOn" DATE,
    "dlExpiry" DATE,
    "panEnc" TEXT,
    "panLast4" TEXT,
    "addressEnc" TEXT,
    "emergencyNameEnc" TEXT,
    "emergencyPhoneEnc" TEXT,
    "emergencyPhoneLast4" TEXT,
    "updatedByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffDocument" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT,
    "expiresOn" DATE,
    "checkedByStaffId" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffProfile_staffId_key" ON "StaffProfile"("staffId");

-- CreateIndex
CREATE INDEX "StaffDocument_staffId_idx" ON "StaffDocument"("staffId");

-- CreateIndex
CREATE UNIQUE INDEX "StaffDocument_staffId_kind_key" ON "StaffDocument"("staffId", "kind");

-- Row level security (same as every other table; the app connects as its own role)
ALTER TABLE "StaffProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StaffDocument" ENABLE ROW LEVEL SECURITY;

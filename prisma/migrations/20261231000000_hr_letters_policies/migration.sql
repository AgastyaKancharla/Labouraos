-- HR wave 3: letters engine and policy sign-off (additive only: five new tables, no change to an existing one).

-- CreateTable
CREATE TABLE "HrLetterTemplate" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "refPrefix" TEXT NOT NULL,
    "needsMoney" BOOLEAN NOT NULL DEFAULT false,
    "body" TEXT NOT NULL,
    "reviewNotes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "approvedByStaffId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HrLetterTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrPolicy" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "appliesTo" TEXT[],
    "optionalFor" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'draft',
    "approvedByStaffId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HrPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrLetterCounter" (
    "id" TEXT NOT NULL,
    "lastValue" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HrLetterCounter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffLetter" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "templateVersion" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "needsMoney" BOOLEAN NOT NULL DEFAULT false,
    "refNo" TEXT NOT NULL,
    "renderedText" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "fileKey" TEXT NOT NULL,
    "issuedByStaffId" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffLetter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffPolicyAcceptance" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "policyKey" TEXT NOT NULL,
    "policyVersion" INTEGER NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL,
    "recordedByStaffId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "scanFileKey" TEXT,
    "scanContentType" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffPolicyAcceptance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HrLetterTemplate_key_status_idx" ON "HrLetterTemplate"("key", "status");
CREATE UNIQUE INDEX "HrLetterTemplate_key_version_key" ON "HrLetterTemplate"("key", "version");
CREATE INDEX "HrPolicy_key_status_idx" ON "HrPolicy"("key", "status");
CREATE UNIQUE INDEX "HrPolicy_key_version_key" ON "HrPolicy"("key", "version");
CREATE UNIQUE INDEX "StaffLetter_refNo_key" ON "StaffLetter"("refNo");
CREATE INDEX "StaffLetter_staffId_issuedAt_idx" ON "StaffLetter"("staffId", "issuedAt");
CREATE INDEX "StaffLetter_templateKey_idx" ON "StaffLetter"("templateKey");
CREATE UNIQUE INDEX "StaffPolicyAcceptance_staffId_policyKey_policyVersion_key" ON "StaffPolicyAcceptance"("staffId", "policyKey", "policyVersion");
CREATE INDEX "StaffPolicyAcceptance_staffId_idx" ON "StaffPolicyAcceptance"("staffId");

-- Row level security (same as every other table; the app connects as its own role)
ALTER TABLE "HrLetterTemplate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrPolicy" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrLetterCounter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StaffLetter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StaffPolicyAcceptance" ENABLE ROW LEVEL SECURITY;

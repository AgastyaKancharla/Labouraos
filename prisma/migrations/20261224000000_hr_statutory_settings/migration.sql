-- HR wave 1: statutory rate sets and the company switches (additive only).

-- CreateTable
CREATE TABLE "StatutoryRate" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "effectiveFromMonth" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "note" TEXT,
    "setByStaffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StatutoryRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyStatutory" (
    "id" TEXT NOT NULL DEFAULT 'company',
    "pfEnabled" BOOLEAN NOT NULL DEFAULT false,
    "esiEnabled" BOOLEAN NOT NULL DEFAULT false,
    "ptEnabled" BOOLEAN NOT NULL DEFAULT false,
    "lwfEnabled" BOOLEAN NOT NULL DEFAULT false,
    "pfCode" TEXT,
    "esiCode" TEXT,
    "ptRegistrationNo" TEXT,
    "lwfNo" TEXT,
    "tan" TEXT,
    "shopsEstablishmentNo" TEXT,
    "updatedByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyStatutory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StatutoryRate_kind_effectiveFromMonth_idx" ON "StatutoryRate"("kind", "effectiveFromMonth");

-- Row level security on, no policies: the Supabase Data API exposes nothing; the app reads through Prisma.
ALTER TABLE "StatutoryRate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CompanyStatutory" ENABLE ROW LEVEL SECURITY;

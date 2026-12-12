-- Petrol allowance for field agents (owner, 11 Dec 2026): a fixed monthly line set by the CEO only.
-- Additive only: one new table and nullable columns. Nothing existing changes until the CEO sets an amount.
CREATE TABLE "StaffAllowance" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "monthlyPaise" INTEGER NOT NULL,
    "effectiveFromMonth" TEXT NOT NULL,
    "note" TEXT,
    "setByStaffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffAllowance_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "StaffAllowance" ENABLE ROW LEVEL SECURITY;
CREATE INDEX "StaffAllowance_staffId_kind_effectiveFromMonth_idx" ON "StaffAllowance"("staffId", "kind", "effectiveFromMonth");

ALTER TABLE "PayrollLine" ADD COLUMN "petrolMonthlyPaise" INTEGER;
ALTER TABLE "PayrollLine" ADD COLUMN "petrolPaise" INTEGER;
ALTER TABLE "PayrollRun" ADD COLUMN "petrolInStatutoryWages" BOOLEAN;
ALTER TABLE "CompanyStatutory" ADD COLUMN "petrolInPfEsiWages" BOOLEAN;

-- HR wave 1: statutory lines on the salary sheet (additive only: new columns with defaults).

-- AlterTable
ALTER TABLE "PayrollRun" ADD COLUMN "statutoryApplied" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "PayrollLine" ADD COLUMN "lwfPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "employerPfPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "employerEsiPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "employerLwfPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "pfWagesPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "esiWagesPaise" INTEGER NOT NULL DEFAULT 0;

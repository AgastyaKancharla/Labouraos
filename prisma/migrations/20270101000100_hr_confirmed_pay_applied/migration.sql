-- HR additions 2 (11 Dec 2026): the CEO applies the confirmed pay in one click after probation confirmation. Additive only.
ALTER TABLE "HrJoinerRequest" ADD COLUMN "confirmedPayAppliedAt" TIMESTAMP(3),
ADD COLUMN "confirmedPayAppliedMonth" TEXT;

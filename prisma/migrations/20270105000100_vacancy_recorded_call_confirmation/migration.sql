-- Vacancy confirmation without a code (owner decision, 13 Dec 2026; setting NO_CODE_PROOF, default off).
-- Additive only: nullable columns. Nothing is read or written by the application while NO_CODE_PROOF=off.
ALTER TABLE "Vacancy"
  ADD COLUMN "confirmationCallRecordId" TEXT,
  ADD COLUMN "confirmationNote" TEXT,
  ADD COLUMN "confirmationDetailsHash" TEXT,
  ADD COLUMN "confirmationProofMethod" TEXT,
  ADD COLUMN "confirmationProofRef" TEXT,
  ADD COLUMN "confirmationLinkId" TEXT,
  ADD COLUMN "confirmationIpHash" TEXT,
  ADD COLUMN "confirmationDevice" TEXT;

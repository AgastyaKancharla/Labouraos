-- 21 Dec 2026 (business scenario test): the candidate is asked "Were you offered the job?" at the end of the slot
-- whatever result the owner gave, also when he gave it early in the app. Additive only: one nullable column.
-- Rows whose owner result request already went (resultRequestSentAt) were asked with it.

ALTER TABLE "Interview" ADD COLUMN "candidateCheckSentAt" TIMESTAMP(3);
UPDATE "Interview" SET "candidateCheckSentAt" = "resultRequestSentAt" WHERE "resultRequestSentAt" IS NOT NULL;

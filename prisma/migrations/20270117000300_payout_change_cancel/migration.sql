-- Partner test (21 Dec 2026): a payout details change keeps what it replaced, so it can be cancelled
-- during the 48-hour wait and the old details come back with their own status. Additive only.
ALTER TABLE "PayoutAccount" ADD COLUMN "replacedAccountId" TEXT;
ALTER TABLE "PayoutAccount" ADD COLUMN "replacedAccountStatus" TEXT;
ALTER TABLE "PayoutAccount" ADD COLUMN "changeCancelledAt" TIMESTAMP(3);

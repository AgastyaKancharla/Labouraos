-- 1 Dec 2026 (owner): a business's first hire is ₹499 by default (no guarantee) or 15% with the
-- guarantee; every later hire is 15%. The ₹499 is paid right after signing agreement v1.3.
ALTER TABLE "Business" ADD COLUMN "firstHirePlan" TEXT NOT NULL DEFAULT 'starter';
ALTER TABLE "Business" ADD COLUMN "firstHireRequired" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Business" ADD COLUMN "firstHirePaidAt" TIMESTAMP(3);
ALTER TABLE "Business" ADD COLUMN "firstHirePaidOutside" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Business" ADD COLUMN "firstHirePlanChangedAt" TIMESTAMP(3);

ALTER TABLE "Placement" ADD COLUMN "firstHirePlan" TEXT;
ALTER TABLE "Placement" ADD COLUMN "firstHireCreditPaise" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Placement" ADD COLUMN "firstHireUpgradedAt" TIMESTAMP(3);

ALTER TABLE "PricingPolicy" ADD COLUMN "firstHireFeePaise" INTEGER NOT NULL DEFAULT 49900;
ALTER TABLE "PricingPolicy" ADD COLUMN "firstHireRefundDays" INTEGER NOT NULL DEFAULT 15;
ALTER TABLE "PricingPolicy" ADD COLUMN "firstHireRefundTurnDowns" INTEGER NOT NULL DEFAULT 2;

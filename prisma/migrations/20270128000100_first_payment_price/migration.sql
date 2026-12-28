-- The first part of the job seeker registration fee becomes a setting (it was a number in the code). Additive only.
ALTER TABLE "PricingPolicy" ADD COLUMN "firstPaymentPaise" INTEGER NOT NULL DEFAULT 9900;

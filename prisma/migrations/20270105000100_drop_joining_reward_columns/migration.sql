-- Deploy 2 of the joining reward removal (owner, 15 Dec 2026).
-- Deploy 1 (migration 20270105000000) gave these two columns defaults so the old build kept working.
-- The new build no longer reads or writes them, so they can be dropped now.
ALTER TABLE "PricingPolicy" DROP COLUMN IF EXISTS "joiningRewardPaise";
ALTER TABLE "PricingPolicy" DROP COLUMN IF EXISTS "joiningRewardAfterDays";

-- Owner, 15 Dec 2026: the joining reward is removed from the software (switched off since
-- 1 Dec 2026, job seeker terms 1.3 clause 10; the clause itself is removed in terms 1.4).
-- Production has no such payments; the test database may. Rows that point at a reward payment
-- by id (no foreign key, so no cascade) go first. AuditLog rows are kept on purpose.

DELETE FROM "StatusHistory"
 WHERE "subjectType" = 'payment'
   AND "subjectId" IN (SELECT "id" FROM "Payment" WHERE "type" = 'joining_reward');
DELETE FROM "MonthReviewMark"
 WHERE "subjectType" = 'payment'
   AND "subjectId" IN (SELECT "id" FROM "Payment" WHERE "type" = 'joining_reward');
DELETE FROM "Notification"
 WHERE "subjectType" = 'payment'
   AND "subjectId" IN (SELECT "id" FROM "Payment" WHERE "type" = 'joining_reward');
DELETE FROM "ReviewFlag"
 WHERE "subjectType" = 'payment'
   AND "subjectId" IN (SELECT "id" FROM "Payment" WHERE "type" = 'joining_reward');
DELETE FROM "PayoutWebhookEvent"
 WHERE "paymentId" IN (SELECT "id" FROM "Payment" WHERE "type" = 'joining_reward');
-- BankCredit.matchedPaymentId (ON DELETE SET NULL) and TdsReceivable (ON DELETE CASCADE) are handled by their keys.
DELETE FROM "Payment" WHERE "type" = 'joining_reward';

-- The app messages about it (title and body are stored in the row; nothing reads the kind back).
DELETE FROM "CustomerInboxMessage" WHERE "kind" IN ('reward_approved', 'reward_paid');

-- The one-per-placement rule for it.
DROP INDEX IF EXISTS "Payment_one_joining_reward_per_placement";

-- The two settings stop being written by the new code. A default lets new PricingPolicy rows be
-- made without them until the next migration drops the columns, and the previous build (which
-- still writes them) keeps working.
ALTER TABLE "PricingPolicy"
  ALTER COLUMN "joiningRewardPaise" SET DEFAULT 0,
  ALTER COLUMN "joiningRewardAfterDays" SET DEFAULT 30;

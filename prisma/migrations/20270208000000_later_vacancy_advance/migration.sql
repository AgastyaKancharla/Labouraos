-- Owner, 31 Dec 2026: from the second vacancy a business pays 15%, with ₹499 of it upfront. This marks such a ₹499
-- (type first_hire_fee) so that it is never taken for the business's first one. Additive only.
ALTER TABLE "Payment" ADD COLUMN "laterVacancy" BOOLEAN NOT NULL DEFAULT false;

-- Marks the records that a store reviewer's number made (STORE_REVIEW_PHONE), so they never meet a real person or shop.
-- Additive only: two columns, false on every existing row.
ALTER TABLE "JobSeeker" ADD COLUMN "storeReview" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Business" ADD COLUMN "storeReview" BOOLEAN NOT NULL DEFAULT false;

-- One-link business onboarding (16 Dec 2026): additive only.
ALTER TABLE "Business" ADD COLUMN "journeyStartedAt" TIMESTAMP(3);
ALTER TABLE "Business" ADD COLUMN "journeyDoneAt" TIMESTAMP(3);

-- Laboura app (owner, 28 Dec 2026): what a job seeker wants besides the pay (food, place to stay, PF and ESI…).
ALTER TABLE "JobSeeker" ADD COLUMN IF NOT EXISTS "wantedExtras" TEXT[] DEFAULT ARRAY[]::TEXT[];

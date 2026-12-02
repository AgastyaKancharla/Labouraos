-- 3 Dec 2026 (deep check item 30): the owner's candidate photo link lasts until
-- the end of the interview day instead of 5 minutes.
ALTER TYPE "PublicLinkPurpose" ADD VALUE IF NOT EXISTS 'candidate_photo';

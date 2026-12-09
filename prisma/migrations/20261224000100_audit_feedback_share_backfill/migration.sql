-- Audit feedback to agents (9 Dec 2026 plan, PR 4): data only, no schema change.
-- An agent can see his reviews only from the release of the "My quality" screen, so the 48-hour flag window and the
-- 7-day chat window must start there, not at the audit's own date. Every review he has not opened or confirmed yet
-- gets the release time as its `sharedAt`. Reviews he already opened or confirmed (through the API in test) keep theirs.
UPDATE "CallQualityScore"
SET "sharedAt" = NOW()
WHERE "firstSeenAt" IS NULL
  AND "acknowledgedAt" IS NULL;

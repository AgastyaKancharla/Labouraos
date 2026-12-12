-- 12 Dec 2026 (owner decision): the "result by 8 PM the same day" rule is removed.
-- "Interview"."resultDueAt" now means "staff chase the result from": the next morning, 10:30 IST,
-- after the slot ends (src/modules/vacancy/interview-result-chase.ts).
-- Data only and additive: no column, index or enum changes; PricingPolicy."interviewResultDeadline"
-- stays in the table (no longer read). Interviews that already have a result, or are closed, keep
-- their value. Timestamps are stored in UTC without a zone, so the conversion goes UTC -> IST -> UTC.
UPDATE "Interview"
SET "resultDueAt" = (
  (
    (("slotEndsAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date + 1 + TIME '10:30'
  ) AT TIME ZONE 'Asia/Kolkata'
) AT TIME ZONE 'UTC'
WHERE "result" IS NULL
  AND "resultRecordedAt" IS NULL
  AND "status"::text IN ('offered', 'confirmed');

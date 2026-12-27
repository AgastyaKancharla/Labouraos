-- B08 one-time data fix: blank the wrong "LABOURA" payer names on bank credits.
--
-- WHY: the AU bank prints our own company name (LABOURA) in the narration of every UPI credit.
-- Older uploads saved it as the payer's name. It is not the payer. The paying app (Paid via PhonePe etc.)
-- now has its own column ("paidViaApp") on new lines.
--
-- THIS FILE IS NOT RUN BY THE APP, NOT RUN BY THE MIGRATION, AND NOT RUN ON STARTUP.
-- A person with database access runs it ONCE, by hand, after the B08 release is live:
--   psql "$DATABASE_URL" -f docs/release-notes/b08-blank-laboura-payer-names.sql
-- It does not touch UTRs, amounts, matches or any other column except "payerName" and "updatedAt".
-- It never prints UTRs, phone numbers or account numbers (it shows ids and counts only).

BEGIN;

-- 1. Look first: how many lines will change (the analysis of 27 Dec found 17).
SELECT count(*) AS lines_to_blank
FROM "BankCredit"
WHERE upper(btrim("payerName")) = 'LABOURA';

-- 2. Blank them. Only rows whose payer name is exactly LABOURA (any capitals, spaces around it ignored).
UPDATE "BankCredit"
SET "payerName" = NULL,
    "updatedAt" = now()
WHERE upper(btrim("payerName")) = 'LABOURA'
RETURNING id;

-- 3. Check: this must now say 0. If it does not, type ROLLBACK; instead of COMMIT; below.
SELECT count(*) AS lines_still_wrong
FROM "BankCredit"
WHERE upper(btrim("payerName")) = 'LABOURA';

COMMIT;

-- 29 Nov (browser test): vacancy shift labels were stored with a 24-hour clock
-- ("Morning 2 06:30–03:00"). New labels use a 12-hour clock ("Morning 7:00 AM–3:00 PM",
-- business-shift.ts shiftLabel). Rewrite the stored ones that came from a picked shift
-- (they keep their HH:MM times in shiftStartTime / shiftEndTime); free-text shifts are left alone.
UPDATE "Vacancy"
SET "shift" = regexp_replace("shift", ' [0-2][0-9]:[0-5][0-9]–[0-2][0-9]:[0-5][0-9]$', '')
  || ' ' || to_char(to_timestamp("shiftStartTime", 'HH24:MI'), 'FMHH12:MI AM')
  || '–' || to_char(to_timestamp("shiftEndTime", 'HH24:MI'), 'FMHH12:MI AM')
WHERE "shift" ~ ' [0-2][0-9]:[0-5][0-9]–[0-2][0-9]:[0-5][0-9]$'
  AND "shiftStartTime" ~ '^[0-2][0-9]:[0-5][0-9]$'
  AND "shiftEndTime" ~ '^[0-2][0-9]:[0-5][0-9]$';

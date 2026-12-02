-- A weekly day off or holiday worked is never late. Rows saved before that rule (PR #201) still
-- carried late minutes (test round 2 Dec: Sunday 29 Nov read "Day off, worked · Late 1 h 35 min").
UPDATE "AttendanceDay" SET "lateMinutes" = 0 WHERE "dayType" = 'off' AND "lateMinutes" > 0;

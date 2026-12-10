-- After-call work can be held while a form opened from the call is unsaved. Additive; the table already has row level security.
ALTER TABLE "AttendanceDay" ADD COLUMN "afterCallHoldAt" TIMESTAMP(3);

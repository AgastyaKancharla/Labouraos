-- 4 Dec 2026 (owner): change the time of a booked interview, or cancel it, and
-- record a "yes" that came after the interview time had passed. Nullable or
-- defaulted columns only; nothing is dropped.
ALTER TABLE "Interview" ADD COLUMN "rescheduledFromId" TEXT;
ALTER TABLE "Interview" ADD COLUMN "rescheduleCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Interview" ADD COLUMN "rescheduleAskedBy" TEXT;
ALTER TABLE "Interview" ADD COLUMN "rescheduleReason" TEXT;
ALTER TABLE "Interview" ADD COLUMN "rescheduledAt" TIMESTAMP(3);
ALTER TABLE "Interview" ADD COLUMN "rescheduledByStaffId" TEXT;
ALTER TABLE "Interview" ADD COLUMN "cancelledAt" TIMESTAMP(3);
ALTER TABLE "Interview" ADD COLUMN "cancelledByStaffId" TEXT;
ALTER TABLE "Interview" ADD COLUMN "cancelNote" TEXT;
ALTER TABLE "Interview" ADD COLUMN "needsNewTimeAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Interview_rescheduledFromId_key" ON "Interview"("rescheduledFromId");

ALTER TABLE "Interview" ADD CONSTRAINT "Interview_rescheduledFromId_fkey" FOREIGN KEY ("rescheduledFromId") REFERENCES "Interview"("id") ON DELETE SET NULL ON UPDATE CASCADE;

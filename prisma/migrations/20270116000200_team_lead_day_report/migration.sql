-- Team Lead redesign (owner, 21 Dec 2026): the Team Lead's end-of-day note to the Manager.
-- Additive only: one new table, nothing else is touched.
CREATE TABLE "TeamLeadDayReport" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "wentWell" TEXT NOT NULL DEFAULT '',
    "stuck" TEXT NOT NULL DEFAULT '',
    "needFromManager" TEXT NOT NULL DEFAULT '',
    "counts" JSONB,
    "sentToStaffId" TEXT,
    "sentAt" TIMESTAMP(3),
    "sentLate" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeamLeadDayReport_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TeamLeadDayReport_staffId_date_key" ON "TeamLeadDayReport"("staffId", "date");
CREATE INDEX "TeamLeadDayReport_sentToStaffId_date_idx" ON "TeamLeadDayReport"("sentToStaffId", "date");
ALTER TABLE "TeamLeadDayReport" ADD CONSTRAINT "TeamLeadDayReport_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TeamLeadDayReport" ENABLE ROW LEVEL SECURITY;

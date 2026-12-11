-- HR additions 12 (11 Dec 2026): week-1 certification for new call and field agents. One new table; nothing existing changes.
CREATE TABLE "HrCertification" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "track" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "trainingStartsOn" DATE NOT NULL,
    "trainingDays" INTEGER NOT NULL,
    "quizRecordId" TEXT,
    "trainingRecordId" TEXT,
    "auditIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "visitIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "decidedByStaffId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdByStaffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HrCertification_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "HrCertification_staffId_attempt_key" ON "HrCertification"("staffId", "attempt");
CREATE INDEX "HrCertification_status_idx" ON "HrCertification"("status");
-- Only one open attempt per person, even if two requests arrive together.
CREATE UNIQUE INDEX "HrCertification_one_open_per_staff" ON "HrCertification"("staffId") WHERE "status" = 'open';

ALTER TABLE "HrCertification" ENABLE ROW LEVEL SECURITY;

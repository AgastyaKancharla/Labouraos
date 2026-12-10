-- HR waves 5 and 6: reviews and improvement plans (additive only: two new tables, with row level security).

CREATE TABLE "StaffReview" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "ratings" JSONB NOT NULL,
    "strengths" TEXT,
    "improve" TEXT,
    "decision" TEXT,
    "extendedTo" DATE,
    "reviewerStaffId" TEXT NOT NULL,
    "sharedAt" TIMESTAMP(3),
    "acknowledgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffReview_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StaffPip" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "goals" JSONB NOT NULL,
    "checkIns" JSONB NOT NULL,
    "ownerStaffId" TEXT NOT NULL,
    "outcome" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdByStaffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffPip_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StaffReview_staffId_createdAt_idx" ON "StaffReview"("staffId", "createdAt");
CREATE INDEX "StaffPip_staffId_startsOn_idx" ON "StaffPip"("staffId", "startsOn");

ALTER TABLE "StaffReview" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StaffPip" ENABLE ROW LEVEL SECURITY;

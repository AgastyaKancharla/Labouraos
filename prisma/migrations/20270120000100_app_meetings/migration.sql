-- Laboura app interviews (switch app_interviews, off by default). Additive only: two new tables, five settings with
-- defaults and one empty column. No existing row changes meaning. No name, phone or other personal detail in the tables.
CREATE TABLE "AppPosition" (
    "id" TEXT NOT NULL,
    "vacancyId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "plan" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'waiting_payment',
    "peopleAllowed" INTEGER NOT NULL,
    "peopleUsed" INTEGER NOT NULL DEFAULT 0,
    "rebookingsAllowed" INTEGER NOT NULL,
    "rebookingsUsed" INTEGER NOT NULL DEFAULT 0,
    "feePaise" INTEGER NOT NULL,
    "gstPaise" INTEGER NOT NULL,
    "feePercent" INTEGER,
    "gstPercent" INTEGER NOT NULL,
    "salaryBasisPaise" INTEGER,
    "paymentId" TEXT,
    "paidAt" TIMESTAMP(3),
    "boughtByAccountId" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppPosition_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AppMeeting" (
    "id" TEXT NOT NULL,
    "positionId" TEXT NOT NULL,
    "matchInterestId" TEXT NOT NULL,
    "vacancyId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "jobSeekerId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'waiting_payment',
    "timesOffered" TIMESTAMP(3)[],
    "timeChosen" TIMESTAMP(3),
    "seekerAskedAt" TIMESTAMP(3),
    "seekerPayBy" TIMESTAMP(3),
    "seekerAcceptedAt" TIMESTAMP(3),
    "interviewId" TEXT,
    "bookedAt" TIMESTAMP(3),
    "businessAnswer" TEXT,
    "businessAnsweredAt" TIMESTAMP(3),
    "seekerAnswer" TEXT,
    "seekerAnsweredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppMeeting_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AppPosition_paymentId_key" ON "AppPosition"("paymentId");
CREATE INDEX "AppPosition_vacancyId_status_idx" ON "AppPosition"("vacancyId", "status");
CREATE INDEX "AppPosition_businessId_status_idx" ON "AppPosition"("businessId", "status");
CREATE UNIQUE INDEX "AppMeeting_interviewId_key" ON "AppMeeting"("interviewId");
CREATE INDEX "AppMeeting_positionId_status_idx" ON "AppMeeting"("positionId", "status");
CREATE INDEX "AppMeeting_matchInterestId_idx" ON "AppMeeting"("matchInterestId");
CREATE INDEX "AppMeeting_jobSeekerId_status_idx" ON "AppMeeting"("jobSeekerId", "status");
CREATE INDEX "AppMeeting_businessId_status_idx" ON "AppMeeting"("businessId", "status");
CREATE INDEX "AppMeeting_status_seekerPayBy_idx" ON "AppMeeting"("status", "seekerPayBy");

ALTER TABLE "AppMeeting" ADD CONSTRAINT "AppMeeting_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "AppPosition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PricingPolicy" ADD COLUMN "appSinglePlanPeople" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "PricingPolicy" ADD COLUMN "appFullPlanPeople" INTEGER NOT NULL DEFAULT 3;
ALTER TABLE "PricingPolicy" ADD COLUMN "appFreeRebookings" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "PricingPolicy" ADD COLUMN "appSeekerInterviews" INTEGER NOT NULL DEFAULT 3;
ALTER TABLE "PricingPolicy" ADD COLUMN "appSeekerPayHours" INTEGER NOT NULL DEFAULT 24;

ALTER TABLE "Placement" ADD COLUMN "appPositionId" TEXT;

-- Row level security on the new tables, like every other table (row-level-security.spec.ts).
ALTER TABLE "AppPosition" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AppMeeting" ENABLE ROW LEVEL SECURITY;

-- Laboura app shop check: five empty columns on Business and one index. No existing row changes.
ALTER TABLE "Business" ADD COLUMN "mapsPlaceKey" TEXT,
ADD COLUMN "appCheckStatus" TEXT,
ADD COLUMN "appCheckReason" TEXT,
ADD COLUMN "appCheckedAt" TIMESTAMP(3),
ADD COLUMN "appCheckedByStaffId" TEXT;
CREATE INDEX "Business_mapsPlaceKey_idx" ON "Business"("mapsPlaceKey");

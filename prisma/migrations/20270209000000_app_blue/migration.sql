-- The new Laboura app (docs/customer-app-api.md §30). Additive only: three new tables and eight empty columns. No existing
-- row changes. Nothing here is read or written while the app_* switches of §30 are off.

-- Every permission given or taken back in the app, with the exact words shown. Rows are only added, never changed.
CREATE TABLE "AppPermissionRecord" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "given" BOOLEAN NOT NULL,
    "noticeVersion" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "words" TEXT NOT NULL,
    "wordsHash" TEXT NOT NULL,
    "sessionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppPermissionRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AppPermissionRecord_subjectType_subjectId_permission_idx" ON "AppPermissionRecord"("subjectType", "subjectId", "permission");
CREATE INDEX "AppPermissionRecord_accountId_idx" ON "AppPermissionRecord"("accountId");

-- "Apply" tapped before the fee or the ID check was done: sent by itself when both are.
CREATE TABLE "AppHeldApplication" (
    "id" TEXT NOT NULL,
    "jobSeekerId" TEXT NOT NULL,
    "vacancyId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'waiting',
    "droppedReason" TEXT,
    "settledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppHeldApplication_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AppHeldApplication_jobSeekerId_vacancyId_key" ON "AppHeldApplication"("jobSeekerId", "vacancyId");
CREATE INDEX "AppHeldApplication_status_idx" ON "AppHeldApplication"("status");
ALTER TABLE "AppHeldApplication" ADD CONSTRAINT "AppHeldApplication_jobSeekerId_fkey" FOREIGN KEY ("jobSeekerId") REFERENCES "JobSeeker"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AppHeldApplication" ADD CONSTRAINT "AppHeldApplication_vacancyId_fkey" FOREIGN KEY ("vacancyId") REFERENCES "Vacancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The photo a job seeker adds in the app, and the blurred copy businesses see before they pay (paths in the private bucket).
CREATE TABLE "AppProfilePhoto" (
    "jobSeekerId" TEXT NOT NULL,
    "photoPath" TEXT,
    "photoAddedAt" TIMESTAMP(3),
    "blurredPath" TEXT,
    "blurredFromPath" TEXT,
    "blurredFromAt" TIMESTAMP(3),
    "failedFromAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppProfilePhoto_pkey" PRIMARY KEY ("jobSeekerId")
);
ALTER TABLE "AppProfilePhoto" ADD CONSTRAINT "AppProfilePhoto_jobSeekerId_fkey" FOREIGN KEY ("jobSeekerId") REFERENCES "JobSeeker"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- "None of these times suit me": the free times the job seeker sent, and the staff task when it still does not work out.
ALTER TABLE "AppMeeting" ADD COLUMN "seekerFreeTimes" JSONB,
ADD COLUMN "seekerAskedTimesAt" TIMESTAMP(3),
ADD COLUMN "askedTimesCount" INTEGER,
ADD COLUMN "declineReason" TEXT;

-- "The person joined", as the business said it in the app. Staff still confirm it on a call with both; nothing starts from this.
ALTER TABLE "Placement" ADD COLUMN "businessSaidJoinedOn" DATE,
ADD COLUMN "businessSaidJoinedAt" TIMESTAMP(3);

-- The business switched "Show my business to job seekers" off in the app: its vacancies are hidden there.
ALTER TABLE "Business" ADD COLUMN "appHiddenAt" TIMESTAMP(3);

-- A complaint the customer wrote in the app: the profile that may read its status.
ALTER TABLE "Complaint" ADD COLUMN "customerProfileId" TEXT;
CREATE INDEX "Complaint_customerProfileId_idx" ON "Complaint"("customerProfileId");

-- Row level security on the new tables, like every other table (row-level-security.spec.ts).
ALTER TABLE "AppPermissionRecord" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AppHeldApplication" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AppProfilePhoto" ENABLE ROW LEVEL SECURITY;

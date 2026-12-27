-- "Interested" in the Laboura app (switch app_jobs_and_people, off by default). A new table only (additive): one row per
-- job seeker and vacancy, with an opaque ref for the business app. No name, phone or other personal detail in it.
CREATE TABLE "MatchInterest" (
    "id" TEXT NOT NULL,
    "vacancyId" TEXT NOT NULL,
    "jobSeekerId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "seekerSaidAt" TIMESTAMP(3),
    "businessSaidAt" TIMESTAMP(3),
    "seekerAccountId" TEXT,
    "businessAccountId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "followUpTaskId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MatchInterest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MatchInterest_ref_key" ON "MatchInterest"("ref");

-- CreateIndex
CREATE INDEX "MatchInterest_jobSeekerId_idx" ON "MatchInterest"("jobSeekerId");

-- CreateIndex
CREATE INDEX "MatchInterest_businessId_idx" ON "MatchInterest"("businessId");

-- CreateIndex
CREATE INDEX "MatchInterest_followUpTaskId_idx" ON "MatchInterest"("followUpTaskId");

-- CreateIndex
CREATE UNIQUE INDEX "MatchInterest_vacancyId_jobSeekerId_key" ON "MatchInterest"("vacancyId", "jobSeekerId");

-- AddForeignKey
ALTER TABLE "MatchInterest" ADD CONSTRAINT "MatchInterest_vacancyId_fkey" FOREIGN KEY ("vacancyId") REFERENCES "Vacancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchInterest" ADD CONSTRAINT "MatchInterest_jobSeekerId_fkey" FOREIGN KEY ("jobSeekerId") REFERENCES "JobSeeker"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row level security on the new table, like every other table (row-level-security.spec.ts).
ALTER TABLE "MatchInterest" ENABLE ROW LEVEL SECURITY;

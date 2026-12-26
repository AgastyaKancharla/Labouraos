-- The result of a call or chat about one job seeker for one vacancy (owner, 26 Dec 2026, the vacancy work card). A new table
-- only (additive). No phone number in it. One live mark per vacancy, person and kind (the unique "liveKey", empty once lifted;
-- always empty for "no_answer", where every try is its own row).
CREATE TABLE "VacancyMatchMark" (
    "id" TEXT NOT NULL,
    "vacancyId" TEXT NOT NULL,
    "jobSeekerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "reason" TEXT,
    "note" TEXT,
    "untilDate" DATE,
    "callBackAt" TIMESTAMP(3),
    "staffId" TEXT NOT NULL,
    "callRecordId" TEXT,
    "liveKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "liftedAt" TIMESTAMP(3),
    "liftedByStaffId" TEXT,
    "liftedReason" TEXT,

    CONSTRAINT "VacancyMatchMark_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VacancyMatchMark_liveKey_key" ON "VacancyMatchMark"("liveKey");

-- CreateIndex
CREATE INDEX "VacancyMatchMark_vacancyId_jobSeekerId_idx" ON "VacancyMatchMark"("vacancyId", "jobSeekerId");

-- CreateIndex
CREATE INDEX "VacancyMatchMark_jobSeekerId_kind_liftedAt_idx" ON "VacancyMatchMark"("jobSeekerId", "kind", "liftedAt");

-- CreateIndex
CREATE INDEX "VacancyMatchMark_vacancyId_kind_liftedAt_idx" ON "VacancyMatchMark"("vacancyId", "kind", "liftedAt");

-- Row level security on the new table, like every other table (row-level-security.spec.ts).
ALTER TABLE "VacancyMatchMark" ENABLE ROW LEVEL SECURITY;

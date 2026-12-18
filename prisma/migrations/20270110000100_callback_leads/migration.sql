-- "Call back later" leads (owner, 19 Dec 2026). Additive only: one new table.
-- Someone on a call gave part of their details and said no or hung up: the agent keeps what was typed with a time to call
-- back, and later finishes the registration. Not a job seeker, not in the job pool, never counted as a registration.
CREATE TABLE "CallbackLead" (
  "id" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "name" TEXT,
  "phone" TEXT NOT NULL,
  "data" JSONB NOT NULL,
  "note" TEXT,
  "callBackAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "doneAt" TIMESTAMP(3),
  "jobSeekerId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CallbackLead_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CallbackLead_staffId_status_callBackAt_idx" ON "CallbackLead"("staffId", "status", "callBackAt");
CREATE INDEX "CallbackLead_phone_idx" ON "CallbackLead"("phone");
ALTER TABLE "CallbackLead" ENABLE ROW LEVEL SECURITY;

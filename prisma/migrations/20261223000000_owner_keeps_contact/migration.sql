-- 9 Dec 2026 (owner decision): the person's own agent keeps a WhatsApp conversation or partner lead even off shift;
-- untouched for 2 working hours it moves to another agent. Additive only.
ALTER TABLE "WhatsAppConversation"
  ADD COLUMN "ownerWaitSeconds" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "ownerWaitCountedAt" TIMESTAMP(3),
  ADD COLUMN "escalatedAt" TIMESTAMP(3),
  ADD COLUMN "escalatedFromStaffId" TEXT;

ALTER TABLE "ReferralLead"
  ADD COLUMN "assignmentReason" TEXT,
  ADD COLUMN "ownerWaitSeconds" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "ownerWaitCountedAt" TIMESTAMP(3),
  ADD COLUMN "escalatedAt" TIMESTAMP(3),
  ADD COLUMN "escalatedFromStaffId" TEXT;

-- WhatsApp registration reminders (owner, 10 Dec 2026): a reminder waits while the person still has
-- their registration page open. Additive only: one nullable column, no change to existing rows.

-- AlterTable
ALTER TABLE "PublicLink" ADD COLUMN "lastSeenAt" TIMESTAMP(3);

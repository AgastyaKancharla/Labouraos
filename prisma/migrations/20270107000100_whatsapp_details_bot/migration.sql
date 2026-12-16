-- WhatsApp details bot (owner, 16 Dec 2026). Additive only: four nullable columns, nothing is changed or removed.
ALTER TABLE "WhatsAppConversation" ADD COLUMN "botStep" TEXT;
ALTER TABLE "WhatsAppConversation" ADD COLUMN "botAnswers" JSONB;
ALTER TABLE "WhatsAppConversation" ADD COLUMN "botDoneAt" TIMESTAMP(3);

-- Missed-call WhatsApp message (owner, 16 Dec 2026): when it was sent for this missed call (one per number per 12 hours).
ALTER TABLE "CallbackTask" ADD COLUMN "missedCallMessageAt" TIMESTAMP(3);

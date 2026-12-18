-- WhatsApp details bot v2 (owner, 18 Dec 2026). Additive only: two nullable columns, nothing is changed or removed.
-- When the person asked for a call ("call me", "agent"): agents see a red "Wants a call" tag.
ALTER TABLE "WhatsAppConversation" ADD COLUMN "urgentAt" TIMESTAMP(3);
-- The bot's one nudge after 30 quiet minutes went (once per chat).
ALTER TABLE "WhatsAppConversation" ADD COLUMN "botNudgedAt" TIMESTAMP(3);

-- 3 Dec 2026 (pending list item 14): the WhatsApp welcome bot. For a number Laboura does not
-- know yet: language, then job / staff / refer, then up to 4 short questions; the answers wait
-- for the agent as a draft. Stops when an agent writes or after 10 quiet minutes.
ALTER TABLE "WhatsAppConversation" ADD COLUMN "botStep" TEXT;
ALTER TABLE "WhatsAppConversation" ADD COLUMN "botLanguage" TEXT;
ALTER TABLE "WhatsAppConversation" ADD COLUMN "botIntent" TEXT;
ALTER TABLE "WhatsAppConversation" ADD COLUMN "botAnswers" JSONB;
ALTER TABLE "WhatsAppConversation" ADD COLUMN "botStartedAt" TIMESTAMP(3);
ALTER TABLE "WhatsAppConversation" ADD COLUMN "botUpdatedAt" TIMESTAMP(3);

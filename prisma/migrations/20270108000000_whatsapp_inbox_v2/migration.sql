-- WhatsApp inbox v2 (owner, 18 Dec 2026). Additive only: nullable columns and two defaulted ones, one index. Nothing is changed or removed.
ALTER TABLE "WhatsAppConversation" ADD COLUMN "lastMessageAt" TIMESTAMP(3);
ALTER TABLE "WhatsAppConversation" ADD COLUMN "lastMessagePreview" TEXT;
ALTER TABLE "WhatsAppConversation" ADD COLUMN "agentLastReadAt" TIMESTAMP(3);
ALTER TABLE "WhatsAppConversation" ADD COLUMN "unreadCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "WhatsAppConversation" ADD COLUMN "adSourceId" TEXT;
ALTER TABLE "WhatsAppConversation" ADD COLUMN "adHeadline" TEXT;
ALTER TABLE "WhatsAppConversation" ADD COLUMN "adBody" TEXT;
ALTER TABLE "WhatsAppConversation" ADD COLUMN "adCtwaClid" TEXT;
ALTER TABLE "WhatsAppConversation" ADD COLUMN "adAt" TIMESTAMP(3);
ALTER TABLE "WhatsAppConversation" ADD COLUMN "lastTypingAt" TIMESTAMP(3);

ALTER TABLE "WhatsAppMessage" ADD COLUMN "replyToProviderId" TEXT;
ALTER TABLE "WhatsAppMessage" ADD COLUMN "interactiveId" TEXT;
ALTER TABLE "WhatsAppMessage" ADD COLUMN "reaction" TEXT;
ALTER TABLE "WhatsAppMessage" ADD COLUMN "latitude" DOUBLE PRECISION;
ALTER TABLE "WhatsAppMessage" ADD COLUMN "longitude" DOUBLE PRECISION;
ALTER TABLE "WhatsAppMessage" ADD COLUMN "locationName" TEXT;
ALTER TABLE "WhatsAppMessage" ADD COLUMN "locationAddress" TEXT;
ALTER TABLE "WhatsAppMessage" ADD COLUMN "forwarded" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "WhatsAppMessage" ADD COLUMN "errorCode" TEXT;

-- Newest activity and its short text, from the messages already there (unreadCount starts at 0).
UPDATE "WhatsAppConversation" c
SET "lastMessageAt" = m."createdAt",
    "lastMessagePreview" = left(
      CASE m."mediaType"
        WHEN 'image' THEN '📷 Photo'
        WHEN 'audio' THEN '🎤 Voice message'
        WHEN 'document' THEN '📄 Document'
        WHEN 'video' THEN '🎥 Video'
        WHEN 'sticker' THEN 'Sticker'
        ELSE coalesce(m."body", '')
      END
      || CASE WHEN m."mediaType" IS NOT NULL AND m."body" IS NOT NULL AND regexp_replace(m."body", '^\[[a-z]+\]\s*', '') <> ''
              THEN ' ' || regexp_replace(m."body", '^\[[a-z]+\]\s*', '') ELSE '' END,
      120)
FROM (
  SELECT DISTINCT ON ("conversationId") "conversationId", "createdAt", "body", "mediaType"
  FROM "WhatsAppMessage"
  ORDER BY "conversationId", "createdAt" DESC, "id" DESC
) m
WHERE m."conversationId" = c."id";

CREATE INDEX "WhatsAppConversation_status_lastMessageAt_idx" ON "WhatsAppConversation"("status", "lastMessageAt");

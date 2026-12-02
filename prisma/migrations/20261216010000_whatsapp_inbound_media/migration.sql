-- 3 Dec 2026 (deep check item 37): a voice note, photo, video or document a person sends
-- on WhatsApp keeps Meta's media id, so the agent can play or open it (fetched from Meta
-- when opened; Laboura stores no copy).
ALTER TABLE "WhatsAppMessage" ADD COLUMN "mediaId" TEXT;
ALTER TABLE "WhatsAppMessage" ADD COLUMN "mediaType" TEXT;
ALTER TABLE "WhatsAppMessage" ADD COLUMN "mimeType" TEXT;

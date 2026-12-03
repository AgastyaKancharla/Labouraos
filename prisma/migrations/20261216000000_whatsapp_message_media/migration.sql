-- Item 37 (3 Dec 2026): an incoming voice note, photo, video or document keeps Meta's media id and type,
-- so the agent can play or view it from the inbox. The file itself stays at Meta (kept there for 30 days);
-- nothing is copied to Laboura's storage.
ALTER TABLE "WhatsAppMessage" ADD COLUMN "mediaId" TEXT;
ALTER TABLE "WhatsAppMessage" ADD COLUMN "mediaType" TEXT;

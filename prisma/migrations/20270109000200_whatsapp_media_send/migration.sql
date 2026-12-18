-- Agents send photos, voice notes and files from the WhatsApp inbox (owner, 18 Dec 2026).
-- Additive only: where the sent file is kept, its type and a document's file name.
ALTER TABLE "WhatsAppMessage" ADD COLUMN "mediaStoragePath" TEXT;
ALTER TABLE "WhatsAppMessage" ADD COLUMN "mediaContentType" TEXT;
ALTER TABLE "WhatsAppMessage" ADD COLUMN "mediaFileName" TEXT;

-- Owner, 21 Dec 2026: mark each extra number for calls, WhatsApp or both, so the right one is picked by itself. Additive only.
ALTER TABLE "ExtraContactNumber" ADD COLUMN "useFor" TEXT;
ALTER TABLE "ExtraContactNumber" ADD CONSTRAINT "ExtraContactNumber_useFor_check" CHECK ("useFor" IS NULL OR "useFor" IN ('calls', 'whatsapp', 'both'));

-- Exact-number look-ups (overnight build, 21 Dec 2026). Indexes only; tables are small, so plain CREATE INDEX is fine.
CREATE INDEX "JobSeeker_whatsappPhone_idx" ON "JobSeeker"("whatsappPhone");
CREATE INDEX "Referral_whatsappPhone_idx" ON "Referral"("whatsappPhone");
CREATE INDEX "Business_contactWhatsAppPhone_idx" ON "Business"("contactWhatsAppPhone");
CREATE INDEX "Business_additionalContactPhone_idx" ON "Business"("additionalContactPhone");
CREATE INDEX "CallRecord_dialledPhoneLast4_createdAt_idx" ON "CallRecord"("dialledPhoneLast4", "createdAt");

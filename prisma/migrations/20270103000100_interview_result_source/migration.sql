-- Who recorded an interview result and how (matchmaker console, owner decision 12 Dec 2026).
-- Additive: three nullable columns. Older results keep NULL (read as owner_link, or field_otp when a field agent recorded it).
ALTER TABLE "Interview" ADD COLUMN "resultSource" TEXT;
ALTER TABLE "Interview" ADD COLUMN "resultCallRecordId" TEXT;
ALTER TABLE "Interview" ADD COLUMN "resultNote" TEXT;
ALTER TABLE "Interview" ADD CONSTRAINT "Interview_resultSource_check" CHECK ("resultSource" IS NULL OR "resultSource" IN ('owner_link', 'owner_app', 'field_otp', 'agent_otp', 'agent_call'));
CREATE INDEX "Interview_resultSource_resultRecordedAt_idx" ON "Interview"("resultSource", "resultRecordedAt");

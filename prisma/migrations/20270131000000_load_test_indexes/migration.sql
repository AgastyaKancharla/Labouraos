-- Load test, 28 Dec 2026: two look-ups that read the whole table.
CREATE INDEX "AppMeeting_vacancyId_idx" ON "AppMeeting"("vacancyId");
CREATE INDEX "CustomerOtpAttempt_accountId_createdAt_idx" ON "CustomerOtpAttempt"("accountId", "createdAt");

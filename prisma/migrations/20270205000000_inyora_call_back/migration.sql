-- Owner, 30 Dec 2026: Inyora promises a call back in one named hour. Additive only.
ALTER TABLE "SalesBotChat" ADD COLUMN "callBackAt" TIMESTAMP(3);
CREATE INDEX "SalesBotChat_callBackAt_idx" ON "SalesBotChat"("callBackAt");

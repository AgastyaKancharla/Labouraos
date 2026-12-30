-- Owner, 30 Dec 2026: once the bank confirms the payment, Inyora sends one welcome with their ID and what we look for. Additive only.
ALTER TABLE "SalesBotChat" ADD COLUMN "welcomedAt" TIMESTAMP(3);

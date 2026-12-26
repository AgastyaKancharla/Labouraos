-- 21 Dec 2026 (job seeker scenario test, problem 5): the payer's own "I have paid" tap (app or chat bot).
-- Never proof of payment; for 24 hours the app says "Checking your payment" instead of asking him to pay again.
ALTER TABLE "Payment" ADD COLUMN "payerSaidPaidAt" TIMESTAMP(3);

-- Money totals audit (4 Dec 2026), owner decisions:
-- * the business ₹499 first hire and a ₹499 first hire adding the guarantee get their own
--   invoice, on the payment, dated in the month paid (same INV series);
-- * a placement's invoice is frozen when issued, so adding the guarantee never rewrites it.
ALTER TABLE "Payment" ADD COLUMN "invoiceCode" TEXT;
ALTER TABLE "Payment" ADD COLUMN "invoiceFeePaise" INTEGER;
ALTER TABLE "Payment" ADD COLUMN "invoiceGstPaise" INTEGER;
CREATE UNIQUE INDEX "Payment_invoiceCode_key" ON "Payment"("invoiceCode");

ALTER TABLE "Placement" ADD COLUMN "invoiceFeePaise" INTEGER;
ALTER TABLE "Placement" ADD COLUMN "invoiceGstPaise" INTEGER;

-- Invoices already issued keep what they printed. A ₹499 first hire's invoice (before this
-- change the ₹499 was invoiced on its placement, GST 0) printed the ₹499 even if the guarantee
-- was added later and rewrote placementFee/gstAmount.
UPDATE "Placement"
SET "invoiceFeePaise" = CASE WHEN "firstHireUpgradedAt" IS NOT NULL THEN "firstHireCreditPaise" ELSE "placementFee" END,
    "invoiceGstPaise" = CASE WHEN "firstHireUpgradedAt" IS NOT NULL THEN 0 ELSE "gstAmount" END
WHERE "invoiceCode" IS NOT NULL;

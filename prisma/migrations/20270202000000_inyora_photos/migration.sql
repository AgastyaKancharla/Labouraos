-- Owner, 29 Dec 2026: Inyora reads payment photos and the CEO confirms them. Additive only.
-- AlterTable
ALTER TABLE "PaymentProof" ADD COLUMN     "decidedAt" TIMESTAMP(3),
ADD COLUMN     "decidedByStaffId" TEXT,
ADD COLUMN     "decision" TEXT,
ADD COLUMN     "decisionNote" TEXT,
ADD COLUMN     "payeeNameShown" TEXT,
ADD COLUMN     "photoWarnings" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "WhatsAppMessage" ADD COLUMN     "photoReadAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "PaymentProof_decidedAt_idx" ON "PaymentProof"("decidedAt");

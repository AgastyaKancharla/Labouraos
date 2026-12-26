-- Payment proof (owner, 28 Dec 2026, money build 1): what a customer or an agent says about a payment (the 12-digit UPI number,
-- the name shown on the payer's app, the amount, the time). A new table only (additive). It is a hint: a payment counts only when a
-- real bank credit with the same UTR and the same amount is linked to it. One row per person and UTR (the unique index); rows with
-- only the last 4 digits have no UTR and so are never joined to a bank credit.
CREATE TABLE "PaymentProof" (
    "id" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "utr" TEXT,
    "utrLast4" TEXT,
    "payerNameShown" TEXT,
    "amountPaise" INTEGER,
    "paidAtShown" TIMESTAMP(3),
    "source" TEXT NOT NULL,
    "capturedByStaffId" TEXT,
    "mediaMessageId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'hint',
    "linkedBankCreditId" TEXT,
    "conflictReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentProof_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentProof_subjectType_subjectId_utr_key" ON "PaymentProof"("subjectType", "subjectId", "utr");

-- CreateIndex
CREATE INDEX "PaymentProof_utr_idx" ON "PaymentProof"("utr");

-- CreateIndex
CREATE INDEX "PaymentProof_subjectType_subjectId_idx" ON "PaymentProof"("subjectType", "subjectId");

-- CreateIndex
CREATE INDEX "PaymentProof_status_createdAt_idx" ON "PaymentProof"("status", "createdAt");

-- Row level security on the new table, like every other table (row-level-security.spec.ts).
ALTER TABLE "PaymentProof" ENABLE ROW LEVEL SECURITY;

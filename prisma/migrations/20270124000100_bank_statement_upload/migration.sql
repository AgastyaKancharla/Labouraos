-- Bank statement upload with no hand work (owner, 28 Dec 2026, money build 2). Additive only: one new column and two new tables.
-- Nothing existing is changed, renamed or removed. The one-time clean-up of the wrong "LABOURA" payer names is NOT here: it is a
-- separate file (docs/release-notes/b08-blank-laboura-payer-names.sql) that a person runs once.

-- The app the customer paid with ("Paid via PhonePe"), read from the AU line's note. It is not the payer.
ALTER TABLE "BankCredit" ADD COLUMN "paidViaApp" TEXT;

-- Money-out lines of a bank statement (refunds sent back, payouts, charges).
CREATE TABLE "BankDebit" (
    "id" TEXT NOT NULL,
    "lineKey" TEXT NOT NULL,
    "bankUtr" TEXT,
    "amountPaise" INTEGER NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "paidDateOnly" BOOLEAN NOT NULL DEFAULT true,
    "payeeName" TEXT,
    "narration" TEXT,
    "balanceAfterPaise" INTEGER,
    "uploadId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'unlinked',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankDebit_pkey" PRIMARY KEY ("id")
);

-- One statement line is entered once.
CREATE UNIQUE INDEX "BankDebit_lineKey_key" ON "BankDebit"("lineKey");
CREATE INDEX "BankDebit_paidAt_idx" ON "BankDebit"("paidAt");
CREATE INDEX "BankDebit_bankUtr_idx" ON "BankDebit"("bankUtr");
CREATE INDEX "BankDebit_uploadId_idx" ON "BankDebit"("uploadId");

-- One row per statement upload: opening and closing balance, the days covered, the balance check and what the matching did.
CREATE TABLE "BankStatementUpload" (
    "id" TEXT NOT NULL,
    "fileKind" TEXT NOT NULL,
    "fromDay" TEXT,
    "toDay" TEXT,
    "openingPaise" INTEGER,
    "closingPaise" INTEGER,
    "creditsPaise" INTEGER NOT NULL DEFAULT 0,
    "debitsPaise" INTEGER NOT NULL DEFAULT 0,
    "balanceStatus" TEXT NOT NULL DEFAULT 'not_checked',
    "balanceDifferencePaise" INTEGER,
    "missingDays" TEXT[],
    "lineCount" INTEGER NOT NULL DEFAULT 0,
    "newCredits" INTEGER NOT NULL DEFAULT 0,
    "newDebits" INTEGER NOT NULL DEFAULT 0,
    "alreadyInBooks" INTEGER NOT NULL DEFAULT 0,
    "linkedByThemselves" INTEGER NOT NULL DEFAULT 0,
    "stillWaiting" INTEGER NOT NULL DEFAULT 0,
    "unreadable" INTEGER NOT NULL DEFAULT 0,
    "uploadedByStaffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankStatementUpload_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BankStatementUpload_createdAt_idx" ON "BankStatementUpload"("createdAt");

-- Row level security on both new tables, like every other table (row-level-security.spec.ts).
ALTER TABLE "BankDebit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BankStatementUpload" ENABLE ROW LEVEL SECURITY;

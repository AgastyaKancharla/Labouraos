-- 5 Dec 2026 (Finance must-haves before Monday): correct or void a statement credit typed
-- wrongly, date-only credits, the opening bank balance and staff salary accounts.
-- New nullable or defaulted columns and new tables only; nothing is dropped.
ALTER TABLE "BankCredit" ADD COLUMN "receivedDateOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BankCredit" ADD COLUMN "voidedAt" TIMESTAMP(3);
ALTER TABLE "BankCredit" ADD COLUMN "voidedByStaffId" TEXT;
ALTER TABLE "BankCredit" ADD COLUMN "voidReason" TEXT;
ALTER TABLE "BankCredit" ADD COLUMN "voidedUtr" TEXT;
ALTER TABLE "BankCredit" ADD COLUMN "voidedMatchedPaymentId" TEXT;

CREATE TABLE "BankOpeningBalance" (
    "id" TEXT NOT NULL,
    "singleton" TEXT NOT NULL DEFAULT 'bank',
    "day" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "note" TEXT,
    "setByStaffId" TEXT NOT NULL,
    "setAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BankOpeningBalance_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BankOpeningBalance_singleton_key" ON "BankOpeningBalance"("singleton");

CREATE TABLE "StaffSalaryAccount" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "maskedValue" TEXT NOT NULL,
    "upiIdEncrypted" TEXT,
    "bankAccountEncrypted" TEXT,
    "ifsc" TEXT,
    "holderName" TEXT NOT NULL,
    "setByStaffId" TEXT NOT NULL,
    "setAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StaffSalaryAccount_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StaffSalaryAccount_staffId_key" ON "StaffSalaryAccount"("staffId");

-- Like every table in public: row-level security on (the app connects as the owner).
ALTER TABLE "BankOpeningBalance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StaffSalaryAccount" ENABLE ROW LEVEL SECURITY;

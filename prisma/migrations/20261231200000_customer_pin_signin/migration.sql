-- PIN sign-in for the customer app (owner, 10 Dec 2026): CUSTOMER_SIGNIN_MODE=pin.
ALTER TABLE "CustomerAccount" ADD COLUMN "pinHash" TEXT;
ALTER TABLE "CustomerAccount" ADD COLUMN "pinSetAt" TIMESTAMP(3);
ALTER TABLE "CustomerAccount" ADD COLUMN "pinFailedAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomerAccount" ADD COLUMN "pinLockedUntil" TIMESTAMP(3);
ALTER TABLE "CustomerAccount" ADD COLUMN "pinLockCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomerAccount" ADD COLUMN "pinSetupAllowedUntil" TIMESTAMP(3);

-- Phone-style call log (16 Dec 2026): additive only. The other person's number on a call with no record, sealed, so "Call again" works.
ALTER TABLE "CallRecord" ADD COLUMN "dialledPhoneEncrypted" TEXT;
ALTER TABLE "CallRecord" ADD COLUMN "dialledPhoneLast4" TEXT;

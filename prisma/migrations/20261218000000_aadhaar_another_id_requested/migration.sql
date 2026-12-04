-- Aadhaar "partly verified" (4 Dec 2026): the Team Lead asked the job seeker for another ID.
ALTER TABLE "IdentityVerification" ADD COLUMN "anotherIdRequestedAt" TIMESTAMP(3);
ALTER TABLE "IdentityVerification" ADD COLUMN "anotherIdRequestedByStaffId" TEXT;

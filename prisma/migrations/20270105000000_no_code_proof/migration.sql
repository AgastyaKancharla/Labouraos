-- Onboarding without codes (owner decision, 13 Dec 2026; setting NO_CODE_PROOF, default off).
-- Additive only: two new tables, nullable columns, and one NOT NULL column made nullable (BusinessAgreement.otpRequestId).
-- Nothing is read or written by the application while NO_CODE_PROOF=off.

-- A number proved without a code (their WhatsApp "Hi", or an answered recorded call). Keyed hash of the number only.
CREATE TABLE "PhoneProof" (
    "id" TEXT NOT NULL,
    "phoneHash" TEXT NOT NULL,
    "phoneLast4" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "proofRef" TEXT NOT NULL,
    "staffId" TEXT,
    "provedAt" TIMESTAMP(3) NOT NULL,
    "subjectType" TEXT,
    "subjectId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhoneProof_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PhoneProof_method_proofRef_key" ON "PhoneProof"("method", "proofRef");
CREATE INDEX "PhoneProof_phoneHash_provedAt_idx" ON "PhoneProof"("phoneHash", "provedAt");
CREATE INDEX "PhoneProof_subjectType_subjectId_idx" ON "PhoneProof"("subjectType", "subjectId");
ALTER TABLE "PhoneProof" ENABLE ROW LEVEL SECURITY;

-- The page pass of a link page: at most 2 browsers per link (enforced by the application).
CREATE TABLE "PublicLinkPass" (
    "id" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "passHash" TEXT NOT NULL,
    "ipHash" TEXT,
    "device" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PublicLinkPass_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PublicLinkPass_linkId_passHash_key" ON "PublicLinkPass"("linkId", "passHash");
CREATE INDEX "PublicLinkPass_linkId_idx" ON "PublicLinkPass"("linkId");
ALTER TABLE "PublicLinkPass" ENABLE ROW LEVEL SECURITY;

-- The number dialled, as a keyed hash, so an answered call by the same agent to the same number can prove it.
ALTER TABLE "CallRecord" ADD COLUMN "customerPhoneHash" TEXT;
CREATE INDEX "CallRecord_staffId_customerPhoneHash_answeredAt_idx" ON "CallRecord"("staffId", "customerPhoneHash", "answeredAt");

-- How the number was proved, with the proof's reference, the hashed IP and a short device text (all null on older rows).
ALTER TABLE "Consent" ADD COLUMN "proofMethod" TEXT, ADD COLUMN "proofRef" TEXT, ADD COLUMN "proofIpHash" TEXT, ADD COLUMN "proofDevice" TEXT, ADD COLUMN "proofLinkId" TEXT, ADD COLUMN "proofPhoneLast4" TEXT;
ALTER TABLE "LegalAcceptance" ADD COLUMN "proofMethod" TEXT, ADD COLUMN "proofRef" TEXT, ADD COLUMN "proofIpHash" TEXT, ADD COLUMN "proofDevice" TEXT, ADD COLUMN "proofLinkId" TEXT, ADD COLUMN "proofPhoneLast4" TEXT;
ALTER TABLE "BusinessAgreement" ADD COLUMN "proofMethod" TEXT, ADD COLUMN "proofRef" TEXT, ADD COLUMN "proofIpHash" TEXT, ADD COLUMN "proofDevice" TEXT, ADD COLUMN "proofLinkId" TEXT, ADD COLUMN "proofPhoneLast4" TEXT;

-- No code typed means no code request to point at.
ALTER TABLE "BusinessAgreement" ALTER COLUMN "otpRequestId" DROP NOT NULL;

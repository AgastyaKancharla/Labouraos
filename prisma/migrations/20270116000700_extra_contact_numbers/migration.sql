-- Owner, 21 Dec 2026: up to 3 extra numbers per business and per job seeker, and "send to another number" (one send only).
-- Additive only: two new tables and one nullable column; nothing dropped or renamed.

CREATE TABLE "ExtraContactNumber" (
    "id" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "createdByStaffId" TEXT,
    "updatedByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExtraContactNumber_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ExtraContactNumber_subjectType_subjectId_phone_key" ON "ExtraContactNumber"("subjectType", "subjectId", "phone");
CREATE INDEX "ExtraContactNumber_phone_idx" ON "ExtraContactNumber"("phone");
CREATE INDEX "ExtraContactNumber_subjectType_subjectId_idx" ON "ExtraContactNumber"("subjectType", "subjectId");
ALTER TABLE "ExtraContactNumber" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "OtherNumberSend" (
    "id" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "phone" TEXT,
    "phoneLast4" TEXT NOT NULL,
    "extraNumberId" TEXT,
    "channel" TEXT NOT NULL,
    "sentBy" TEXT,
    "linkId" TEXT,
    "paymentId" TEXT,
    "staffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OtherNumberSend_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OtherNumberSend_subjectType_subjectId_createdAt_idx" ON "OtherNumberSend"("subjectType", "subjectId", "createdAt");
ALTER TABLE "OtherNumberSend" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "CallRecord" ADD COLUMN "extraNumberId" TEXT;

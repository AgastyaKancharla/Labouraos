-- Runtime switches the CEO turns on and off from the app (overnight build, 21 Dec 2026). Additive only.
CREATE TABLE "RuntimeSwitch" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RuntimeSwitch_pkey" PRIMARY KEY ("key")
);
ALTER TABLE "RuntimeSwitch" ENABLE ROW LEVEL SECURITY;

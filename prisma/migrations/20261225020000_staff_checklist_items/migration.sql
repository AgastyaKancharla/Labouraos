-- HR wave 3: onboarding and exit checklist answers (additive only: one new table).

-- CreateTable
CREATE TABLE "StaffChecklistItem" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "list" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT,
    "onDate" DATE,
    "doneByStaffId" TEXT NOT NULL,
    "doneAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StaffChecklistItem_staffId_idx" ON "StaffChecklistItem"("staffId");

-- CreateIndex
CREATE UNIQUE INDEX "StaffChecklistItem_staffId_list_key_key" ON "StaffChecklistItem"("staffId", "list", "key");

-- Row level security (same as every other table; the app connects as its own role)
ALTER TABLE "StaffChecklistItem" ENABLE ROW LEVEL SECURITY;

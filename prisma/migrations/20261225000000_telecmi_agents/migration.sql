-- TeleCMI calling agents managed on screen by the CEO (additive only: one new table).

-- CreateTable
CREATE TABLE "TeleCmiAgent" (
    "id" TEXT NOT NULL,
    "callingPhone" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "createdByStaffId" TEXT NOT NULL,
    "updatedByStaffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeleCmiAgent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TeleCmiAgent_callingPhone_key" ON "TeleCmiAgent"("callingPhone");

-- CreateIndex
CREATE UNIQUE INDEX "TeleCmiAgent_agentId_key" ON "TeleCmiAgent"("agentId");

-- Row level security (same as every other table; the app connects as its own role)
ALTER TABLE "TeleCmiAgent" ENABLE ROW LEVEL SECURITY;

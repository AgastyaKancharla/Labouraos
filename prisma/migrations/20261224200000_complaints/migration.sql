-- Complaints module (additive only: two new tables).

-- CreateTable
CREATE TABLE "Complaint" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "complainantKind" TEXT NOT NULL,
    "complainantId" TEXT,
    "complainantCode" TEXT,
    "category" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "routedTo" TEXT NOT NULL,
    "ownerStaffId" TEXT,
    "loggedByStaffId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "ackDueAt" TIMESTAMP(3) NOT NULL,
    "acknowledgedAt" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3) NOT NULL,
    "outcome" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closedByStaffId" TEXT,
    "reopenCount" INTEGER NOT NULL DEFAULT 0,
    "lastReopenedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Complaint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ComplaintEvent" (
    "id" TEXT NOT NULL,
    "complaintId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "byStaffId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ComplaintEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Complaint_code_key" ON "Complaint"("code");
CREATE INDEX "Complaint_status_dueAt_idx" ON "Complaint"("status", "dueAt");
CREATE INDEX "Complaint_ownerStaffId_status_idx" ON "Complaint"("ownerStaffId", "status");
CREATE INDEX "Complaint_routedTo_status_idx" ON "Complaint"("routedTo", "status");
CREATE INDEX "Complaint_loggedByStaffId_idx" ON "Complaint"("loggedByStaffId");
CREATE INDEX "ComplaintEvent_complaintId_createdAt_idx" ON "ComplaintEvent"("complaintId", "createdAt");

-- AddForeignKey
ALTER TABLE "ComplaintEvent" ADD CONSTRAINT "ComplaintEvent_complaintId_fkey" FOREIGN KEY ("complaintId") REFERENCES "Complaint"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row level security (same as every other table; the app connects as its own role)
ALTER TABLE "Complaint" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ComplaintEvent" ENABLE ROW LEVEL SECURITY;

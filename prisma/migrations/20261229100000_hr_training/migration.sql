-- HR training and certification (additive only: two new tables).

CREATE TABLE "HrTrainingCourse" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "kind" TEXT NOT NULL,
    "roles" TEXT[],
    "validForMonths" INTEGER,
    "passMarkPercent" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdByStaffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HrTrainingCourse_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrTrainingRecord" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "assignedOn" DATE NOT NULL,
    "dueOn" DATE NOT NULL,
    "completedOn" DATE,
    "scorePercent" INTEGER,
    "passed" BOOLEAN,
    "validUntil" DATE,
    "note" TEXT,
    "assignedByStaffId" TEXT NOT NULL,
    "recordedByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HrTrainingRecord_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "HrTrainingCourse_key_key" ON "HrTrainingCourse"("key");
CREATE INDEX "HrTrainingRecord_staffId_idx" ON "HrTrainingRecord"("staffId");
CREATE INDEX "HrTrainingRecord_courseId_idx" ON "HrTrainingRecord"("courseId");
CREATE INDEX "HrTrainingRecord_completedOn_idx" ON "HrTrainingRecord"("completedOn");

ALTER TABLE "HrTrainingRecord" ADD CONSTRAINT "HrTrainingRecord_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "HrTrainingCourse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row level security (same as every other table; the app connects as its own role)
ALTER TABLE "HrTrainingCourse" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrTrainingRecord" ENABLE ROW LEVEL SECURITY;

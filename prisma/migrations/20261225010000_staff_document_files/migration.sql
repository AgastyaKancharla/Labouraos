-- HR staff documents: the file behind a checked paper. Additive; the table already has row level security.
ALTER TABLE "StaffDocument" ADD COLUMN "filePath" TEXT;
ALTER TABLE "StaffDocument" ADD COLUMN "fileName" TEXT;
ALTER TABLE "StaffDocument" ADD COLUMN "fileContentType" TEXT;
ALTER TABLE "StaffDocument" ADD COLUMN "fileSizeBytes" INTEGER;
ALTER TABLE "StaffDocument" ADD COLUMN "fileUploadedAt" TIMESTAMP(3);
ALTER TABLE "StaffDocument" ADD COLUMN "fileUploadedByStaffId" TEXT;

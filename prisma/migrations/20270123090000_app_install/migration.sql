-- CreateTable: one copy of the Laboura app on one phone, from its first opening (CEO page "Laboura app").
CREATE TABLE "AppInstall" (
    "id" TEXT NOT NULL,
    "installationId" TEXT NOT NULL,
    "step" TEXT NOT NULL DEFAULT 'opened',
    "stepAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "firstOpenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastOpenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "phoneEncrypted" TEXT,
    "numberAt" TIMESTAMP(3),
    "accountId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppInstall_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AppInstall_installationId_key" ON "AppInstall"("installationId");

-- CreateIndex
CREATE INDEX "AppInstall_firstOpenAt_idx" ON "AppInstall"("firstOpenAt");

-- CreateIndex
CREATE INDEX "AppInstall_step_stepAt_idx" ON "AppInstall"("step", "stepAt");

-- CreateIndex
CREATE INDEX "AppInstall_accountId_idx" ON "AppInstall"("accountId");

-- AddForeignKey
ALTER TABLE "AppInstall" ADD CONSTRAINT "AppInstall_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "CustomerAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The phones that signed in before this table existed: first seen when they first signed in.
INSERT INTO "AppInstall" ("id", "installationId", "step", "stepAt", "firstOpenAt", "lastOpenAt", "accountId", "createdAt", "updatedAt")
SELECT DISTINCT ON ("installationId") gen_random_uuid()::text, "installationId", 'signed_in', "createdAt", "createdAt", "lastSeenAt", "accountId", "createdAt", CURRENT_TIMESTAMP
FROM "CustomerDevice" ORDER BY "installationId", "createdAt";

-- Row level security on the new table, like every other table (row-level-security.spec.ts).
ALTER TABLE "AppInstall" ENABLE ROW LEVEL SECURITY;

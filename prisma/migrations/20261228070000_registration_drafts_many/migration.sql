-- Owner, 28 Dec 2026: an agent keeps any number of unfinished forms, not one per kind.
ALTER TABLE "RegistrationDraft" ADD COLUMN "slot" TEXT NOT NULL DEFAULT '';
-- Drafts already waiting get their own slot, so a later save or submit never replaces them.
UPDATE "RegistrationDraft" SET "slot" = "id";
DROP INDEX "RegistrationDraft_staffId_kind_key";
CREATE UNIQUE INDEX "RegistrationDraft_staffId_kind_slot_key" ON "RegistrationDraft"("staffId", "kind", "slot");
CREATE INDEX "RegistrationDraft_staffId_kind_updatedAt_idx" ON "RegistrationDraft"("staffId", "kind", "updatedAt");

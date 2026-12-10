-- Quality Auditor (9 Dec 2026): one active quality auditor per Manager.
-- Staff.role is plain text, so the new role needs no enum change; this partial unique index is the only database
-- change and is purely additive. It backs the 409 "This Manager already has a quality auditor" check in the staff
-- service (create, move to another Manager, reactivate) so two requests at the same moment cannot both pass it.
CREATE UNIQUE INDEX "Staff_one_quality_auditor_per_manager"
  ON "Staff"("reportsToId")
  WHERE "role" = 'quality_auditor' AND "status" <> 'deactivated';

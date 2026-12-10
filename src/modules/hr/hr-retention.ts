/**
 * How long HR keeps what it keeps (plan `hr-complete-console-plan-2026-12-09.md`, section 5.6).
 *
 * LAWYER TO CONFIRM (plan question Q-L7): every period below is a PROPOSAL. Nothing here has been checked
 * by a lawyer yet, so the retention job starts in dry-run mode (`HR_RETENTION_DRY_RUN`, on unless it is
 * set to `0`): it counts what it would clear and deletes nothing. These numbers live in this one file and
 * nowhere else; change them here when the lawyer answers.
 *
 * Money records (payslips, pay and statutory records) are NOT handled here: they follow the 8-year rule
 * in AGENTS.md section 6 and are never touched by the HR job.
 */
export const HR_RETENTION_LAWYER_TO_CONFIRM = true;

/** ID, address and police-check papers are kept this many months after the person LEFT (Staff.deactivatedAt). */
export const HR_ID_DOCUMENTS_KEPT_MONTHS_AFTER_LEAVING = 6;

/**
 * The joining-file kinds (src/modules/hr/joining-checklist.ts) that count as "ID, address and police
 * certificate" papers. The StaffDocument row itself stays (its `kind` and status are the history of what
 * HR saw); what goes after the period is the stored file and the free-text details on the row.
 */
export const HR_ID_DOCUMENT_KINDS: readonly string[] = [
  'id_proof',
  'pan_card',
  'driving_licence',
  'address_proof',
  'police_verification',
];

/** The environment variable that switches deleting on. Anything but the text `0` means dry run. */
export const HR_RETENTION_DRY_RUN_ENV = 'HR_RETENTION_DRY_RUN';

/** True (the default) until the variable is set to `0`: the job then only counts. */
export function hrRetentionDryRun(env: Record<string, string | undefined> = process.env): boolean {
  return (env[HR_RETENTION_DRY_RUN_ENV] ?? '').trim() !== '0';
}

/** `months` calendar months before `now`, in UTC; 31 Aug minus 6 months is 28/29 Feb, never a day in March. */
export function monthsBefore(now: Date, months: number): Date {
  const result = new Date(now.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

/** The latest `deactivatedAt` whose ID, address and police papers are now due to go. */
export function idDocumentsCutoff(now: Date): Date {
  return monthsBefore(now, HR_ID_DOCUMENTS_KEPT_MONTHS_AFTER_LEAVING);
}

/**
 * The rule, as a pure function: a person's ID, address and police papers are due once they LEFT and the
 * period has passed. Someone still working (or reactivated, so `deactivatedAt` is empty) is never due.
 */
export function idDocumentsDue(deactivatedAt: Date | null | undefined, now: Date): boolean {
  if (!deactivatedAt) return false;
  return deactivatedAt.getTime() <= idDocumentsCutoff(now).getTime();
}

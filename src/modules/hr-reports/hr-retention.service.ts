import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { SYSTEM_ACTOR_ID } from '../../common/audit/system-actor';
import { PrismaService } from '../../common/prisma/prisma.service';
import { HR_ID_DOCUMENT_KINDS, hrRetentionDryRun, idDocumentsCutoff, monthsBefore } from '../hr/hr-retention';
import { INSURANCE_NOMINEE_KEEP_MONTHS } from '../hr-insurance/insurance-rules';

/**
 * Where the stored files of a person's papers are deleted (the private store, `AgreementDocumentStorage`).
 * The file columns on StaffDocument are added by another PR (feat/hr-document-files, #365); until it
 * merges there is nothing to delete and `NoHrDocumentFiles` is used. After #365 merges, a remover that
 * reads the file path columns of the person's rows of these kinds, deletes the objects and clears the
 * columns is provided under `HR_DOCUMENT_FILE_REMOVER` and nothing else in this job changes.
 */
export const HR_DOCUMENT_FILE_REMOVER = 'HR_DOCUMENT_FILE_REMOVER';

export interface HrDocumentFileRemover {
  /** False while the schema on this branch has no file columns (so there is nothing to remove). */
  readonly wired: boolean;
  /** Deletes the stored files of one person's papers of these kinds; returns how many files went. */
  removeFiles(staffId: string, kinds: readonly string[]): Promise<number>;
}

export class NoHrDocumentFiles implements HrDocumentFileRemover {
  readonly wired = false;
  async removeFiles(): Promise<number> {
    return 0;
  }
}

/** Numbers only (they are kept in the JobRun row and the audit row). */
export interface HrRetentionResult {
  dryRun: boolean;
  /** 1 when the stored-file part is connected (after #365), else 0. */
  filesWired: number;
  /** People who left more than the period ago and still have details on a paper of these kinds. */
  peopleDue: number;
  /** Rows of those kinds that still hold a note or an expiry date. */
  documentRowsDue: number;
  /** Rows whose note and expiry date were cleared (0 in a dry run). */
  documentRowsCleared: number;
  /** Stored files deleted (0 in a dry run, and while the file part is not connected). */
  filesRemoved: number;
  /** People whose clearing failed (logged without the person; counted only). */
  failed: number;
}

export const HR_RETENTION_AUDIT_ACTION = 'hr.retention_run';

/**
 * The nightly clean-up of HR data (plan 5.6, PR 28): ID, address and police papers, a set period after the
 * person LEFT. The StaffDocument rows stay with their kind and status (the history of what HR saw); the
 * free-text note and the expiry date are cleared and, once #365 has merged, the stored file is deleted.
 * It never touches payslips, payroll, invoices or any customer record, and it works one person at a time.
 *
 * Dry run (the default, `HR_RETENTION_DRY_RUN` unless it is `0`): counts only, deletes nothing. Every run
 * leaves one audit row with counts and field names only, never a name, a code or a file name.
 */
@Injectable()
export class HrRetentionService {
  private readonly logger = new Logger(HrRetentionService.name);
  private readonly files: HrDocumentFileRemover;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() @Inject(HR_DOCUMENT_FILE_REMOVER) files?: HrDocumentFileRemover,
  ) {
    this.files = files ?? new NoHrDocumentFiles();
  }

  async sweep(now: Date, options: { dryRun?: boolean } = {}): Promise<HrRetentionResult> {
    const dryRun = options.dryRun ?? hrRetentionDryRun();
    const cutoff = idDocumentsCutoff(now);
    const result: HrRetentionResult = {
      dryRun,
      filesWired: this.files.wired ? 1 : 0,
      peopleDue: 0,
      documentRowsDue: 0,
      documentRowsCleared: 0,
      filesRemoved: 0,
      failed: 0,
    };

    const left = await this.prisma.staff.findMany({
      where: { status: 'deactivated', deactivatedAt: { not: null, lte: cutoff } },
      select: { id: true },
    });
    const rows = left.length
      ? await this.prisma.staffDocument.findMany({
          where: {
            staffId: { in: left.map((s) => s.id) },
            kind: { in: [...HR_ID_DOCUMENT_KINDS] },
            OR: [{ note: { not: null } }, { expiresOn: { not: null } }],
          },
          select: { staffId: true },
        })
      : [];
    const perPerson = new Map<string, number>();
    for (const row of rows) perPerson.set(row.staffId, (perPerson.get(row.staffId) ?? 0) + 1);
    result.peopleDue = perPerson.size;
    result.documentRowsDue = rows.length;

    if (!dryRun) {
      for (const [staffId, count] of perPerson) {
        try {
          result.filesRemoved += await this.files.removeFiles(staffId, HR_ID_DOCUMENT_KINDS);
          await this.prisma.staffDocument.updateMany({
            where: { staffId, kind: { in: [...HR_ID_DOCUMENT_KINDS] } },
            data: { note: null, expiresOn: null },
          });
          result.documentRowsCleared += count;
        } catch (error) {
          result.failed += 1;
          this.logger.error(`HR retention: clearing one person's papers failed: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }

    await this.auditRun(result);
    await this.sweepInsurance(now, dryRun);
    this.logger.log(
      `HR retention ${dryRun ? '(dry run) ' : ''}due: ${result.peopleDue} people, ${result.documentRowsDue} rows; cleared ${result.documentRowsCleared} rows, ${result.filesRemoved} files, ${result.failed} failed`,
    );
    return result;
  }

  /**
   * The nominee's name and the member reference are cleared INSURANCE_NOMINEE_KEEP_MONTHS (12, lawyer to confirm) after
   * the cover ended. The cover row stays (who was covered and when). Never stops the rest of the sweep; one audit row
   * (counts and field names) only when something is due.
   */
  async sweepInsurance(now: Date, dryRun: boolean): Promise<{ due: number; cleared: number }> {
    try {
      const cutoff = monthsBefore(now, INSURANCE_NOMINEE_KEEP_MONTHS);
      const where = { coveredTo: { not: null, lte: cutoff }, OR: [{ nomineeNameEnc: { not: null } }, { memberRefEnc: { not: null } }] };
      const due = await this.prisma.staffInsuranceMember.count({ where });
      let cleared = 0;
      if (!dryRun && due > 0) {
        const res = await this.prisma.staffInsuranceMember.updateMany({ where, data: { nomineeNameEnc: null, memberRefEnc: null, memberRefLast4: null } });
        cleared = res.count;
      }
      if (due > 0) {
        await this.audit.log({ actorId: SYSTEM_ACTOR_ID, action: HR_RETENTION_AUDIT_ACTION, entityType: 'HrRetention', entityCode: 'insurance-nominees', after: { dryRun, rowsDue: due, rowsCleared: cleared }, changedFields: cleared > 0 ? ['nomineeName', 'memberRef'] : [] });
      }
      return { due, cleared };
    } catch (error) {
      this.logger.error(`HR retention: insurance nominees step failed: ${error instanceof Error ? error.message : String(error)}`);
      return { due: 0, cleared: 0 };
    }
  }

  /** One row per run: counts and the names of the fields cleared, nothing that identifies a person. */
  private async auditRun(result: HrRetentionResult): Promise<void> {
    try {
      await this.audit.log({
        actorId: SYSTEM_ACTOR_ID,
        action: HR_RETENTION_AUDIT_ACTION,
        entityType: 'HrRetention',
        entityCode: 'staff-documents',
        after: {
          dryRun: result.dryRun,
          filesWired: result.filesWired,
          peopleDue: result.peopleDue,
          documentRowsDue: result.documentRowsDue,
          documentRowsCleared: result.documentRowsCleared,
          filesRemoved: result.filesRemoved,
          failed: result.failed,
        },
        changedFields: result.documentRowsCleared > 0 ? ['note', 'expiresOn'] : [],
      });
    } catch (error) {
      this.logger.error(`HR retention audit row not written: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

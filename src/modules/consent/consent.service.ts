import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ConsentClock } from './consent-clock';
import { REQUIRED_CONSENT_PURPOSES_BY_SUBJECT } from './consent.constants';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { AuditService } from '../../common/audit/audit.service';
import type { TickProof } from '../../common/page-gate/page-gate.service';

export interface GrantConsentDto {
  subjectType: string;
  subjectId: string;
  purpose: string;
  noticeVersion: string;
  language: string;
  method: string;
  otpRequestId?: string | null;
  /** NO_CODE_PROOF: how the number was proved when no code was typed (saved on the consent row). Absent: as before. */
  proof?: TickProof | null;
}

export interface WithdrawConsentDto {
  subjectType: string;
  subjectId: string;
  purpose: string;
  withdrawnMethod?: string | null;
  withdrawnByStaffId?: string | null;
  withdrawnCallRecordId?: string | null;
}

@Injectable()
export class ConsentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ConsentClock,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Records a consent grant for (subjectType, subjectId, purpose, noticeVersion) — once (17 Nov, rev 198):
   * - already given under this notice version and not withdrawn: nothing is stored again, the row (and the
   *   time it was first given) stays as it is;
   * - a not-withdrawn row that says "not given" (granted = false) is turned into a grant, as before;
   * - given again after a withdrawal: a NEW row; the withdrawn row stays untouched as history;
   * - a new noticeVersion is a new row (re-consent), the older version's row is kept.
   * The database allows one live (not withdrawn) row per key (partial unique index Consent_live_purpose_key).
   * The new row is written with INSERT … ON CONFLICT DO NOTHING on that index, so two submits at the same
   * moment (a double tap) store it once and neither fails — also inside a transaction, which a unique-key
   * error would abort.
   */
  async grant(dto: GrantConsentDto, client: Prisma.TransactionClient | PrismaService = this.prisma) {
    const key = { subjectType: dto.subjectType, subjectId: dto.subjectId, purpose: dto.purpose, noticeVersion: dto.noticeVersion };
    const now = this.clock.now();
    const current = () =>
      client.consent.findFirst({
        where: { subjectType: key.subjectType, subjectId: key.subjectId, purpose: key.purpose, noticeVersion: key.noticeVersion, withdrawnAt: null },
        orderBy: { createdAt: 'desc' },
      });
    const grantRow = (id: string) =>
      client.consent.update({
        where: { id },
        data: { granted: true, language: dto.language, method: dto.method, otpRequestId: dto.otpRequestId ?? null, grantedAt: now },
      });
    // NO_CODE_PROOF: the proof of the number goes on the row that was just granted (written out field by field).
    const withProof = async (row: Awaited<ReturnType<typeof grantRow>>) => {
      if (!dto.proof) return row;
      return client.consent.update({
        where: { id: row.id },
        data: {
          proofMethod: dto.proof.method,
          proofRef: dto.proof.ref,
          proofLinkId: dto.proof.linkId,
          proofPhoneLast4: dto.proof.phoneLast4,
          proofIpHash: dto.proof.ipHash,
          proofDevice: dto.proof.device,
        },
      });
    };
    const existing = await current();
    if (existing) return existing.granted && existing.grantedAt ? existing : withProof(await grantRow(existing.id));

    // Given again after an agent withdrew it on a call: the withdrawal stays in its own row; the audit log says so.
    const previous = await client.consent.findFirst({
      where: { subjectType: key.subjectType, subjectId: key.subjectId, purpose: key.purpose, noticeVersion: key.noticeVersion },
      orderBy: { createdAt: 'desc' },
    });
    if (previous?.withdrawnAt && previous.withdrawnByStaffId) {
      await this.auditService.log({
        actorId: previous.withdrawnByStaffId,
        action: 'consent_withdrawal_history_preserved',
        entityType: 'consent',
        entityCode: previous.id,
        before: {
          withdrawnAt: previous.withdrawnAt.toISOString(),
          withdrawnMethod: previous.withdrawnMethod,
          withdrawnByStaffId: previous.withdrawnByStaffId,
          withdrawnCallRecordId: previous.withdrawnCallRecordId,
        },
        after: { consentRegranted: true, newRow: true },
        changedFields: [],
        reason: 'Consent given again by OTP after an agent withdrawal; the withdrawn row is kept and a new row records the grant',
      });
    }
    // Times as UTC wall-clock, like every Prisma-written timestamp, whatever the session's time zone.
    await client.$executeRaw`
      INSERT INTO "Consent" ("id", "subjectType", "subjectId", "purpose", "noticeVersion", "granted", "language", "method", "otpRequestId", "grantedAt", "updatedAt")
      VALUES (${randomUUID()}, ${key.subjectType}, ${key.subjectId}, ${key.purpose}, ${key.noticeVersion}, true, ${dto.language}, ${dto.method}, ${dto.otpRequestId ?? null}, (${now.toISOString()}::timestamptz AT TIME ZONE 'UTC'), (${now.toISOString()}::timestamptz AT TIME ZONE 'UTC'))
      ON CONFLICT ("subjectType", "subjectId", "purpose", "noticeVersion") WHERE "withdrawnAt" IS NULL DO NOTHING`;
    // Ours, or the one a request at the same moment stored.
    const row = await current();
    if (!row) throw new Error('Consent could not be recorded');
    return withProof(row.granted && row.grantedAt ? row : await grantRow(row.id));
  }

  /**
   * Withdraws consent for (subjectType, subjectId, purpose) by setting granted = false and withdrawnAt = now.
   * Preserves historical rows (never deletes).
   * If an active job seeker withdraws call_recording or job_matching, transitions their status to paused.
   */
  async withdraw(dto: WithdrawConsentDto) {
    const now = this.clock.now();

    const changed = await this.prisma.consent.updateMany({
      where: {
        subjectType: dto.subjectType,
        subjectId: dto.subjectId,
        purpose: dto.purpose,
        granted: true,
        withdrawnAt: null,
      },
      data: {
        granted: false,
        withdrawnAt: now,
        withdrawnMethod: dto.withdrawnMethod ?? null,
        withdrawnByStaffId: dto.withdrawnByStaffId ?? null,
        withdrawnCallRecordId: dto.withdrawnCallRecordId ?? null,
      },
    });

    // A withdrawal of call_recording or job_matching by an active job seeker moves status to paused
    if (
      changed.count > 0 &&
      dto.subjectType === 'job_seeker' &&
      (dto.purpose === 'call_recording' || dto.purpose === 'job_matching')
    ) {
      const seeker = await this.prisma.jobSeeker.findUnique({
        where: { id: dto.subjectId },
      });

      if (seeker && seeker.status === 'active') {
        await this.prisma.$transaction(async (tx) => {
          const updateData: Record<string, unknown> = {
            status: 'paused',
          };
          if ('pausedAt' in Prisma.JobSeekerScalarFieldEnum) {
            updateData.pausedAt = now;
          }

          await tx.jobSeeker.update({
            where: { id: seeker.id },
            data: updateData as Prisma.JobSeekerUpdateInput,
          });

          await recordStatusChange(tx, {
            subjectType: 'job_seeker',
            subjectId: seeker.id,
            fromStatus: 'active',
            toStatus: 'paused',
            reason: `Consent withdrawn for ${dto.purpose}`,
            changedAt: now,
          });
        });
      }
    }

    return { withdrawn: changed.count > 0 };
  }

  /**
   * Returns true only when every required purpose for that subjectType has a row with
   * grantedAt set and withdrawnAt null.
   */
  async hasAllRequired(subjectType: string, subjectId: string): Promise<boolean> {
    const requiredPurposes = REQUIRED_CONSENT_PURPOSES_BY_SUBJECT[subjectType];
    if (!requiredPurposes || requiredPurposes.length === 0) {
      return false;
    }

    const activeConsents = await this.prisma.consent.findMany({
      where: {
        subjectType,
        subjectId,
        purpose: { in: [...requiredPurposes] },
        granted: true,
        grantedAt: { not: null },
        withdrawnAt: null,
      },
      select: {
        purpose: true,
      },
    });

    const activePurposeSet = new Set(activeConsents.map((c) => c.purpose));
    return requiredPurposes.every((purpose) => activePurposeSet.has(purpose));
  }

  /**
   * Returns true if active (granted = true, grantedAt != null, withdrawnAt = null) consent exists for (subjectType, subjectId, purpose).
   */
  async hasConsent(subjectType: string, subjectId: string, purpose: string): Promise<boolean> {
    const row = await this.prisma.consent.findFirst({
      where: {
        subjectType,
        subjectId,
        purpose,
        granted: true,
        grantedAt: { not: null },
        withdrawnAt: null,
      },
    });
    return Boolean(row);
  }

  /**
   * Returns all consent records for a given subject.
   */
  async getConsents(subjectType: string, subjectId: string) {
    return this.prisma.consent.findMany({
      where: { subjectType, subjectId },
      orderBy: { createdAt: 'desc' },
    });
  }
}

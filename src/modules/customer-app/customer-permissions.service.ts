import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { ConsentClock } from '../consent/consent-clock';
import { CONSENT_NOTICES } from '../consent/consent-notices';
import { DEFAULT_NOTICE_VERSION, JOB_SEEKER_CONSENT_PURPOSES, JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';
import { ConsentService } from '../consent/consent.service';
import { CustomerSignInService } from '../customer-account/customer-sign-in.service';

/** The reason ConsentService.withdraw writes when it pauses someone: only that pause ends when the permission comes back. */
const PAUSED_BY_CONSENT = 'Consent withdrawn';

/**
 * Me → Privacy → My permissions (26 Dec 2026). A permission is given in the app with a tick, so it is taken back in the app
 * too, as easily (DPDP Act s.6(4)); calling Laboura stays as the second way. The PIN is asked first, and what happens after
 * is what happens when an agent records it on a call: job matching and call recording pause the profile.
 */
@Injectable()
export class CustomerPermissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly signIn: CustomerSignInService,
    private readonly consent: ConsentService,
    private readonly clock: ConsentClock,
    private readonly audit: AuditService,
  ) {}

  async list(accountId: string, profileId: string) {
    return this.view(await this.seekerId(accountId, profileId));
  }

  async set(accountId: string, sessionId: string, profileId: string, purpose: string, given: unknown) {
    const seekerId = await this.seekerId(accountId, profileId);
    if (!(JOB_SEEKER_CONSENT_PURPOSES as readonly string[]).includes(purpose) || typeof given !== 'boolean') {
      throw new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, 'Unknown permission', { field: 'purpose' });
    }
    const before = await this.live(seekerId);
    if (before.has(purpose) === given) return this.view(seekerId);
    await this.signIn.consumeStepUp(sessionId, 'permissions');
    if (given) {
      await this.consent.grant({ subjectType: 'job_seeker', subjectId: seekerId, purpose, noticeVersion: DEFAULT_NOTICE_VERSION, language: 'en', method: 'in_app', otpRequestId: `customer-step-up:${sessionId}` });
      await this.resume(seekerId);
    } else {
      await this.consent.withdraw({ subjectType: 'job_seeker', subjectId: seekerId, purpose, withdrawnMethod: 'in_app' });
    }
    const seeker = await this.prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId }, select: { code: true } });
    await this.audit.log({
      actorId: 'system',
      action: given ? 'consent_given_again_in_app' : 'consent_withdrawn_in_app',
      entityType: 'job_seeker',
      entityCode: seeker.code,
      before: { purpose, given: !given },
      after: { purpose, given },
      changedFields: ['consentPurposes'],
      reason: 'The job seeker changed it in the Laboura app, after the PIN',
    });
    return this.view(seekerId);
  }

  private async seekerId(accountId: string, profileId: string): Promise<string> {
    const profile = await this.scope.profile(accountId, profileId);
    if (!profile.jobSeekerId) throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'Only a job seeker has these permissions');
    return profile.jobSeekerId;
  }

  private async live(seekerId: string): Promise<Map<string, Date | null>> {
    const rows = await this.prisma.consent.findMany({
      where: { subjectType: 'job_seeker', subjectId: seekerId, granted: true, grantedAt: { not: null }, withdrawnAt: null },
      orderBy: { grantedAt: 'asc' },
      select: { purpose: true, grantedAt: true },
    });
    const live = new Map<string, Date | null>();
    for (const row of rows) if (!live.has(row.purpose)) live.set(row.purpose, row.grantedAt);
    return live;
  }

  private async view(seekerId: string) {
    const live = await this.live(seekerId);
    return {
      permissions: JOB_SEEKER_CONSENT_PURPOSES.map((purpose) => ({
        purpose,
        title: CONSENT_NOTICES[purpose].en.title,
        description: CONSENT_NOTICES[purpose].en.description,
        /** What happens when it is taken back. */
        withdrawal: CONSENT_NOTICES[purpose].en.withdrawal,
        required: (JOB_SEEKER_REQUIRED_CONSENT_PURPOSES as readonly string[]).includes(purpose),
        given: live.has(purpose),
        givenAt: live.get(purpose) ?? null,
      })),
    };
  }

  /** Every needed permission is back: a profile that was paused only because one was taken back works again. */
  private async resume(seekerId: string): Promise<void> {
    if (!(await this.consent.hasAllRequired('job_seeker', seekerId))) return;
    const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: seekerId }, select: { status: true } });
    if (seeker?.status !== 'paused') return;
    const last = await this.prisma.statusHistory.findFirst({ where: { subjectType: 'job_seeker', subjectId: seekerId }, orderBy: { changedAt: 'desc' }, select: { toStatus: true, reason: true } });
    if (last?.toStatus !== 'paused' || !last.reason?.startsWith(PAUSED_BY_CONSENT)) return;
    await this.prisma.$transaction(async (tx) => {
      await tx.jobSeeker.update({ where: { id: seekerId }, data: { status: 'active', pausedAt: null } });
      await recordStatusChange(tx, { subjectType: 'job_seeker', subjectId: seekerId, fromStatus: 'paused', toStatus: 'active', reason: 'Every permission given again in the app', changedAt: this.clock.now() });
    });
  }
}

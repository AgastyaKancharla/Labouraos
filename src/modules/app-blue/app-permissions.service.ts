import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CUSTOMER_ERROR_CODES } from '../../common/customer-auth/customer-auth.errors';
import { CustomerScopeService, type ScopedProfile } from '../../common/customer-auth/customer-scope.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { APP_STAGED_PERMISSIONS_SWITCH } from '../../common/runtime-switch/runtime-switch.keys';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { ConsentService } from '../consent/consent.service';
import { appSwitchOn, fail, featureOff, invalid, notAllowed } from './app-blue.switches';
import { APP_NOTICE_VERSION } from './app-legal.keys';
import { PERMISSION_RULES, permissionText, permissionTextByHash, ruleOf, type AppPermission, type PermissionRule, type PermissionSubject, type ShownPermission } from './app-permissions';

type Body = Record<string, unknown> | null | undefined;
/** The reason ConsentService.withdraw writes when it pauses someone: only that pause ends when the permission comes back. */
const PAUSED_BY_CONSENT = 'Consent withdrawn';

/**
 * Permissions of the new Laboura app, one at a time (docs/customer-app-api.md §30.4; switch app_staged_permissions, off by default:
 * 404 FEATURE_OFF and nothing is read or written). Every answer is kept with the exact words, language, version and time
 * (AppPermissionRecord); the purposes behind it go to Consent, which matching, sharing and staff already obey. Taking one back is as
 * easy as giving it: no PIN and no code. The consent page of staff links and its notice versions are not touched.
 */
@Injectable()
export class AppPermissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly consent: ConsentService,
    private readonly switches: RuntimeSwitchService,
    private readonly audit: AuditService,
    private readonly clock: CustomerAuthClock,
  ) {}

  on(): Promise<boolean> {
    return appSwitchOn(this.switches, APP_STAGED_PERMISSIONS_SWITCH);
  }

  private async assertOn(): Promise<void> {
    if (!(await this.on())) throw featureOff();
  }

  // ─── Before there is a profile ────────────────────────────────────────

  /** "Use my details to run my account", asked on the number page before anyone has a profile. */
  async accountState(accountId: string, lang: unknown) {
    await this.assertOn();
    const last = await this.lastRecord('account', accountId, 'account');
    const view = (subject: PermissionSubject) => this.shown(permissionText(subject, 'account', lang)!);
    return { given: last?.given ?? false, givenAt: last?.given ? last.createdAt : null, noticeVersion: APP_NOTICE_VERSION, jobSeeker: view('job_seeker'), business: view('business') };
  }

  /** Body { given: true, textHash } with the hash of the words shown (either side's). */
  async setAccount(accountId: string, sessionId: string, body: Body, lang: unknown) {
    await this.assertOn();
    const text = permissionTextByHash('job_seeker', 'account', body?.textHash) ?? permissionTextByHash('business', 'account', body?.textHash);
    if (typeof body?.given !== 'boolean') throw invalid('given must be true or false', 'given');
    if (!text) throw this.textChanged();
    const last = await this.lastRecord('account', accountId, 'account');
    if (last?.given !== body.given) await this.record(accountId, sessionId, 'account', accountId, 'account', body.given, text);
    return this.accountState(accountId, lang);
  }

  /** What was said on the number page counts for the profile made (or found) after it. Never over an answer given on the profile itself. */
  async carryOver(accountId: string, profile: Pick<ScopedProfile, 'kind' | 'jobSeekerId' | 'businessId'>): Promise<void> {
    if (!(await this.on())) return;
    const subject = this.subjectOf(profile);
    if (!subject) return;
    const said = await this.lastRecord('account', accountId, 'account');
    if (!said?.given || (await this.lastRecord(subject.type, subject.id, 'account'))) return;
    await this.prisma.appPermissionRecord.create({
      data: {
        accountId, subjectType: subject.type, subjectId: subject.id, permission: 'account', given: true, noticeVersion: said.noticeVersion,
        language: said.language, words: said.words, wordsHash: said.wordsHash, sessionId: said.sessionId, createdAt: said.createdAt,
      },
    });
    await this.grant(subject, ruleOf(subject.type, 'account')!, said.language);
  }

  // ─── On a profile ─────────────────────────────────────────────────────

  async list(accountId: string, profileId: string, lang: unknown) {
    await this.assertOn();
    const profile = await this.scope.profile(accountId, profileId);
    await this.carryOver(accountId, profile);
    return this.view(profile, lang);
  }

  async set(accountId: string, sessionId: string, profileId: string, permission: string, body: Body, lang: unknown) {
    await this.assertOn();
    const profile = await this.scope.profile(accountId, profileId);
    const subject = this.subjectOf(profile);
    if (!subject) throw notAllowed('A referral partner has no permissions here');
    // The person's own record: a branch manager or helper never decides for the owner.
    if (subject.type === 'business') this.scope.assertBusinessOwner(profile);
    const rule = ruleOf(subject.type, permission);
    if (!rule) throw invalid('Unknown permission', 'permission');
    if (typeof body?.given !== 'boolean') throw invalid('given must be true or false', 'given');
    const text = permissionTextByHash(subject.type, rule.permission, body.textHash);
    if (!text) throw this.textChanged();
    const live = await this.livePurposes(subject);
    const before = rule.purposes.every((purpose) => live.has(purpose));
    const last = await this.lastRecord(subject.type, subject.id, rule.permission);
    // Kept also when the answer is the same as an older consent page's, the first time it is asked here; a repeat adds nothing.
    if (last?.given === body.given && before === body.given) return this.view(profile, lang);
    await this.record(accountId, sessionId, subject.type, subject.id, rule.permission, body.given, text);
    if (body.given) await this.grant(subject, rule, text.language);
    else await this.takeBack(subject, rule);
    // The alert settings page shows the same choice.
    if (rule.permission === 'offers') await this.prisma.customerNotificationSetting.updateMany({ where: { accountId }, data: { promotions: body.given } });
    await this.audit.log({
      actorId: `customer:${accountId}`, action: body.given ? 'customer.app_permission_given' : 'customer.app_permission_taken_back',
      entityType: subject.type, entityCode: await this.codeOf(subject),
      before: { permission: rule.permission, given: before }, after: { permission: rule.permission, given: body.given, noticeVersion: APP_NOTICE_VERSION, language: text.language },
      changedFields: ['consentPurposes'],
    });
    return this.view(profile, lang);
  }

  /** The permission names of these that are not given now (for a step that needs them). */
  async missing(subject: PermissionSubject, subjectId: string, needed: readonly AppPermission[]): Promise<AppPermission[]> {
    const live = await this.livePurposes({ type: subject, id: subjectId });
    return needed.filter((name) => !(ruleOf(subject, name)?.purposes.every((purpose) => live.has(purpose)) ?? false));
  }

  // ─── Inside ───────────────────────────────────────────────────────────

  private subjectOf(profile: Pick<ScopedProfile, 'kind' | 'jobSeekerId' | 'businessId'>): { type: PermissionSubject; id: string } | null {
    if (profile.kind === 'job_seeker' && profile.jobSeekerId) return { type: 'job_seeker', id: profile.jobSeekerId };
    if (profile.kind === 'business' && profile.businessId) return { type: 'business', id: profile.businessId };
    return null;
  }

  private async view(profile: ScopedProfile, lang: unknown) {
    const subject = this.subjectOf(profile);
    if (!subject) return { noticeVersion: APP_NOTICE_VERSION, canChange: false, teamCallsRecorded: false, permissions: [] };
    const [live, records] = await Promise.all([
      this.livePurposes(subject),
      this.prisma.appPermissionRecord.findMany({ where: { subjectType: subject.type, subjectId: subject.id }, orderBy: { createdAt: 'desc' }, take: 200, select: { permission: true } }),
    ]);
    const answered = new Set(records.map((row) => row.permission));
    return {
      noticeVersion: APP_NOTICE_VERSION,
      /** He agreed on a link or a call that calls with our team are recorded. The app's "Record calls" does not change that one. */
      teamCallsRecorded: live.has('call_recording'),
      canChange: subject.type === 'job_seeker' || (profile.role === 'owner' && !profile.branchId),
      permissions: PERMISSION_RULES[subject.type].map((rule) => {
        const given = rule.purposes.every((purpose) => live.has(purpose));
        const times = rule.purposes.map((purpose) => live.get(purpose)?.getTime() ?? 0);
        return {
          permission: rule.permission,
          moment: rule.moment,
          freeChoice: rule.freeChoice,
          given,
          givenAt: given ? new Date(Math.max(...times)) : null,
          /** He said yes or no here before: a permission asked once ("Record this call?") is not asked again. */
          answered: answered.has(rule.permission) || given,
          ...this.shown(permissionText(subject.type, rule.permission, lang)!),
        };
      }),
    };
  }

  private shown(text: ShownPermission) {
    return { title: text.title, uses: text.uses, why: text.why, language: text.language, textHash: text.textHash };
  }

  private textChanged() {
    return fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.TEXT_CHANGED, 'These words changed. Load the page again.', { field: 'textHash' });
  }

  private lastRecord(subjectType: string, subjectId: string, permission: AppPermission) {
    return this.prisma.appPermissionRecord.findFirst({ where: { subjectType, subjectId, permission }, orderBy: { createdAt: 'desc' } });
  }

  private record(accountId: string, sessionId: string, subjectType: string, subjectId: string, permission: AppPermission, given: boolean, text: ShownPermission) {
    return this.prisma.appPermissionRecord.create({
      data: {
        accountId, subjectType, subjectId, permission, given, noticeVersion: APP_NOTICE_VERSION, language: text.language,
        words: text.words, wordsHash: text.textHash, sessionId, createdAt: this.clock.now(),
      },
    });
  }

  private async livePurposes(subject: { type: PermissionSubject; id: string }): Promise<Map<string, Date>> {
    const rows = await this.prisma.consent.findMany({
      where: { subjectType: subject.type, subjectId: subject.id, granted: true, grantedAt: { not: null }, withdrawnAt: null },
      orderBy: { grantedAt: 'asc' },
      select: { purpose: true, grantedAt: true },
    });
    const live = new Map<string, Date>();
    for (const row of rows) if (!live.has(row.purpose)) live.set(row.purpose, row.grantedAt!);
    return live;
  }

  private async grant(subject: { type: PermissionSubject; id: string }, rule: PermissionRule, language: string): Promise<void> {
    for (const purpose of rule.purposes) {
      await this.consent.grant({ subjectType: subject.type, subjectId: subject.id, purpose, noticeVersion: APP_NOTICE_VERSION, language, method: 'in_app', otpRequestId: null });
    }
    if (subject.type === 'job_seeker') await this.moveJobSeeker(subject.id);
    else await this.showBusiness(subject.id);
  }

  private async takeBack(subject: { type: PermissionSubject; id: string }, rule: PermissionRule): Promise<void> {
    for (const purpose of rule.purposes) {
      await this.consent.withdraw({ subjectType: subject.type, subjectId: subject.id, purpose, withdrawnMethod: 'in_app' });
    }
    // "Your vacancies are hidden now. Switch it on again any time."
    if (subject.type === 'business' && !rule.freeChoice) {
      await this.prisma.business.updateMany({ where: { id: subject.id, appHiddenAt: null }, data: { appHiddenAt: this.clock.now() } });
    }
  }

  /** Both needed permissions are live: a new sign-up is "consented", and a pause that came only from taking one back ends. */
  private async moveJobSeeker(jobSeekerId: string): Promise<void> {
    if ((await this.missing('job_seeker', jobSeekerId, ['account', 'profile'])).length > 0) return;
    const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: jobSeekerId }, select: { status: true } });
    if (seeker?.status === 'lead') return this.changeStatus(jobSeekerId, 'lead', 'consented', 'Permissions given in the app');
    if (seeker?.status !== 'paused') return;
    const last = await this.prisma.statusHistory.findFirst({ where: { subjectType: 'job_seeker', subjectId: jobSeekerId }, orderBy: { changedAt: 'desc' }, select: { toStatus: true, reason: true } });
    if (last?.toStatus !== 'paused' || !last.reason?.startsWith(PAUSED_BY_CONSENT)) return;
    await this.changeStatus(jobSeekerId, 'paused', 'active', 'Permissions given again in the app');
  }

  private async changeStatus(jobSeekerId: string, from: string, to: string, reason: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.jobSeeker.updateMany({ where: { id: jobSeekerId, status: from }, data: { status: to, ...(to === 'active' ? { pausedAt: null } : {}) } });
      if (moved.count !== 1) return;
      await recordStatusChange(tx, { subjectType: 'job_seeker', subjectId: jobSeekerId, fromStatus: from, toStatus: to, reason, changedAt: this.clock.now() });
    });
  }

  private async showBusiness(businessId: string): Promise<void> {
    if ((await this.missing('business', businessId, ['account', 'profile'])).length > 0) return;
    await this.prisma.business.updateMany({ where: { id: businessId, appHiddenAt: { not: null } }, data: { appHiddenAt: null } });
  }

  private async codeOf(subject: { type: PermissionSubject; id: string }): Promise<string> {
    const row = subject.type === 'job_seeker'
      ? await this.prisma.jobSeeker.findUnique({ where: { id: subject.id }, select: { code: true } })
      : await this.prisma.business.findUnique({ where: { id: subject.id }, select: { code: true } });
    return row?.code ?? subject.id;
  }
}

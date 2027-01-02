import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CUSTOMER_ERROR_CODES } from '../../common/customer-auth/customer-auth.errors';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { IdService } from '../../common/id/id.service';
import { normaliseIndianMobile } from '../../common/phone/indian-mobile';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { CALL_ANNOUNCEMENT } from '../call/call-announcement';
import { callsBlocked } from '../call/contact-block';
import { ConsentService } from '../consent/consent.service';
import { TELEPHONY_PROVIDER, type TelephonyProvider } from '../telephony/telephony.interface';
import { appCallsOn, fail, featureOff, notAllowed } from './app-blue.switches';
import { APP_CALL_RECORDING } from './app-permissions';

const HOUR_MS = 60 * 60 * 1000;
const CALL_KIND = 'app_call';
/** Calls one account may start an hour. */
export const APP_CALLS_PER_HOUR = 5;

/**
 * "Call through Laboura" on a fixed interview (docs/customer-app-api.md §30.6; switch app_calls, off by default: 404 FEATURE_OFF).
 * Laboura rings both sides and joins them: neither number is ever in an answer. That needs a calling company that can join two
 * people (TelephonyProvider.supportsThreeWayCalls). TeleCMI, in use today, cannot: then the team gets a call to make to both, and the
 * answer says so, so the app never shows "Calling…" for a call nobody made. Recorded only when both sides said yes in the app.
 */
@Injectable()
export class AppCallsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly switches: RuntimeSwitchService,
    private readonly ids: IdService,
    private readonly audit: AuditService,
    private readonly clock: CustomerAuthClock,
    private readonly consent: ConsentService,
    @Inject(TELEPHONY_PROVIDER) private readonly telephony: TelephonyProvider,
  ) {}

  private canJoin(): boolean {
    return Boolean(this.telephony.supportsThreeWayCalls?.() && this.telephony.initiateThreeWayCall);
  }

  private async fixed(accountId: string, profileId: string, meetingId: string) {
    if (!(await appCallsOn(this.switches))) throw featureOff();
    const profile = await this.scope.profile(accountId, profileId);
    if (profile.kind === 'referral') throw notAllowed('This is for a job seeker or a business');
    const meeting = typeof meetingId === 'string' && meetingId.length <= 64
      ? await this.prisma.appMeeting.findFirst({ where: { id: meetingId, ...(profile.kind === 'business' ? { businessId: profile.businessId! } : { jobSeekerId: profile.jobSeekerId! }) } })
      : null;
    const vacancy = meeting
      ? await this.prisma.vacancy.findUniqueOrThrow({ where: { id: meeting.vacancyId }, select: { branchId: true, city: true, branch: { select: { contactPersonPhone: true } }, business: { select: { phone: true, storeReview: true } } } })
      : null;
    if (!meeting || !vacancy || (profile.branchId && vacancy.branchId !== profile.branchId)) throw fail(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.MEETING_NOT_FOUND, 'Interview not found');
    const interview = meeting.interviewId
      ? await this.prisma.interview.findUnique({ where: { id: meeting.interviewId }, select: { id: true, code: true, status: true, slotEndsAt: true, jobSeeker: { select: { phone: true } } } })
      : null;
    const open = meeting.status === 'booked' && interview?.status === 'confirmed' && this.clock.now().getTime() < interview.slotEndsAt.getTime() && !vacancy.business.storeReview;
    return { profile, meeting, vacancy, interview: open ? interview : null };
  }

  /** Before the button is pressed: which of the two it will be, so the app uses the right words. */
  async state(accountId: string, profileId: string, meetingId: string) {
    const { interview } = await this.fixed(accountId, profileId, meetingId);
    return { canCall: interview !== null, way: this.canJoin() ? 'joined_call' : 'team_calls_both' };
  }

  async call(accountId: string, profileId: string, meetingId: string) {
    const { profile, meeting, vacancy, interview } = await this.fixed(accountId, profileId, meetingId);
    if (!interview) throw notAllowed('You can call once the interview is fixed, until it is over');
    for (const subject of [{ subjectType: 'job_seeker', subjectId: meeting.jobSeekerId }, { subjectType: 'business', subjectId: meeting.businessId }]) {
      // Which side asked not to be called is not told.
      if (await callsBlocked(this.prisma, subject as Parameters<typeof callsBlocked>[1])) throw notAllowed('This call is not possible now. Write to Laboura in Help.');
    }
    await this.claim(accountId);
    const fromJobSeeker = profile.kind === 'job_seeker';
    if (!this.canJoin()) return this.teamCalls(accountId, profile.id, interview.code, fromJobSeeker, vacancy.city);

    const [seekerYes, businessYes] = await Promise.all([
      this.consent.hasConsent('job_seeker', meeting.jobSeekerId, APP_CALL_RECORDING), this.consent.hasConsent('business', meeting.businessId, APP_CALL_RECORDING),
    ]);
    const recordCall = seekerYes && businessYes;
    const business = vacancy.branch?.contactPersonPhone || vacancy.business.phone;
    const seeker = interview.jobSeeker.phone;
    const code = await this.ids.generateCode('call');
    const record = await this.prisma.callRecord.create({
      data: {
        code, provider: this.telephony.getCapacity().vendor, providerCallId: `pending-${code}`, direction: 'outbound', staffId: null,
        subjectType: 'job_seeker', subjectId: meeting.jobSeekerId, purpose: 'app_interview_call', relatedType: 'interview', relatedId: interview.id,
        providerStatus: 'initiated', answered: false, announcementPlayed: recordCall,
      },
    });
    const result = await this.telephony.initiateThreeWayCall!({
      // Whoever pressed Call is rung first.
      firstPhone: normaliseIndianMobile(fromJobSeeker ? seeker : business), secondPhone: normaliseIndianMobile(fromJobSeeker ? business : seeker),
      recordCall, ...(recordCall ? { announcement: CALL_ANNOUNCEMENT } : {}), metadata: { callRecordId: record.id },
    }).catch(() => ({ callId: '', status: 'failed' as const }));
    await this.prisma.callRecord.update({ where: { id: record.id }, data: { providerCallId: result.callId || record.providerCallId, ...(result.status === 'failed' ? { providerStatus: 'failed' } : {}) } });
    await this.log(accountId, interview.code, vacancy.city, { way: 'joined_call', recorded: recordCall, callCode: code, status: result.status });
    if (result.status === 'failed') return this.teamCalls(accountId, profile.id, interview.code, fromJobSeeker, vacancy.city);
    return { way: 'joined_call', placed: true, recorded: recordCall };
  }

  /** One open request for each interview and side; pressing again changes nothing. */
  private async teamCalls(accountId: string, profileId: string, interviewCode: string, fromJobSeeker: boolean, city: string) {
    const note = `${interviewCode}: ${fromJobSeeker ? 'the job seeker' : 'the business'} wants to talk to the other side before the interview. Call both and pass it on. Never give a number.`;
    const open = await this.prisma.customerCallbackRequest.findFirst({ where: { accountId, profileId, topic: 'app_call', note, status: { in: ['open', 'assigned'] } }, select: { id: true } });
    if (!open) {
      await this.prisma.customerCallbackRequest.create({ data: { accountId, profileId, topic: 'app_call', note } });
      await this.log(accountId, interviewCode, city, { way: 'team_calls_both' });
    }
    return { way: 'team_calls_both', placed: false, recorded: false };
  }

  private async claim(accountId: string): Promise<void> {
    const now = this.clock.now();
    const mine = await this.prisma.customerOtpAttempt.create({ data: { kind: CALL_KIND, accountId, createdAt: now }, select: { id: true } });
    const recent = await this.prisma.customerOtpAttempt.count({ where: { kind: CALL_KIND, accountId, createdAt: { gte: new Date(now.getTime() - HOUR_MS) } } });
    if (recent <= APP_CALLS_PER_HOUR) return;
    await this.prisma.customerOtpAttempt.deleteMany({ where: { id: mine.id } });
    throw fail(HttpStatus.TOO_MANY_REQUESTS, CUSTOMER_ERROR_CODES.LIMIT_REACHED, 'You called many times. Try again in an hour.');
  }

  /** Codes only: never a number. */
  private async log(accountId: string, interviewCode: string, city: string, after: Record<string, unknown>): Promise<void> {
    await this.audit.log({ actorId: `customer:${accountId}`, action: 'customer.app_call', entityType: 'Interview', entityCode: interviewCode, city, after, changedFields: [] });
  }
}

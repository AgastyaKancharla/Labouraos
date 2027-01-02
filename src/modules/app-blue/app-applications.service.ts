import { Injectable, Logger } from '@nestjs/common';
import { appInterviewsOn } from '../../common/customer-auth/app-interviews';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { AppMeetingService } from '../app-meeting/app-meeting.service';
import { CustomerInterestService } from '../customer-app/customer-interest.service';
import { MatchingService, type AppJob } from '../vacancy/matching.service';
import { featureOff, notAllowed } from './app-blue.switches';
import { AppApplyService } from './app-apply.service';

const PER_RUN = 200;
/** Answers that mean "this job is gone or does not suit any more", so a kept application ends. Any other problem is tried again. */
const ENDS_IT: readonly string[] = [CUSTOMER_ERROR_CODES.NO_LONGER_SUITABLE, CUSTOMER_ERROR_CODES.WORK_NOT_ADDED, CUSTOMER_ERROR_CODES.VACANCY_NOT_FOUND];

export type ApplicationStage = 'held' | 'sent' | 'accepted' | 'booked' | 'result';
type Meeting = { id: string; matchInterestId: string; status: string; interviewId: string | null; timeChosen: Date | null; seekerAskedAt: Date | null; bookedAt: Date | null; seekerAnswer: string | null };

/** Which of the four steps an application is at, and how it ended. The business's payment is its own matter and is not told. */
export function stageOf(row: { status: string; closedReason: string | null }, meeting: Meeting | null, vacancyOpen: boolean): { stage: ApplicationStage; result: string | null } {
  if (meeting) {
    if (meeting.status === 'waiting_seeker' || meeting.status === 'needs_times') {
      // Before he was ever asked for a time, "needs new times" is between the business and us.
      return { stage: meeting.seekerAskedAt ? 'accepted' : 'sent', result: null };
    }
    if (meeting.status === 'booked' || meeting.status === 'check') return { stage: 'booked', result: null };
    if (meeting.status === 'declined') return { stage: 'result', result: 'you_said_no' };
    if (['selected', 'not_selected', 'no_show', 'not_taken'].includes(meeting.status)) return { stage: 'result', result: meeting.status };
  }
  if (row.status === 'closed') return { stage: 'result', result: row.closedReason?.startsWith('seeker:') ? 'you_said_no' : 'not_now' };
  return vacancyOpen ? { stage: 'sent', result: null } : { stage: 'result', result: 'job_closed' };
}

/**
 * "My applications" and the applications that waited for the fee or the ID check (docs/customer-app-api.md §30.2; switch
 * app_pay_to_apply). Read from the pairs and interviews that exist; only a kept application is this service's own.
 */
@Injectable()
export class AppApplicationsService {
  private readonly logger = new Logger(AppApplicationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly clock: CustomerAuthClock,
    private readonly switches: RuntimeSwitchService,
    private readonly apply: AppApplyService,
    private readonly interests: CustomerInterestService,
    private readonly meetings: AppMeetingService,
    private readonly matching: MatchingService,
  ) {
    meetings.onSweep(() => this.sendKept());
  }

  /** Sends what was kept, for everyone whose fee and ID are done now. The two-minute job runs it, and his own list before it shows. */
  async sendKept(jobSeekerId?: string): Promise<number> {
    if (!(await this.apply.on())) return 0;
    const rows = await this.prisma.appHeldApplication.findMany({ where: { status: 'waiting', ...(jobSeekerId ? { jobSeekerId } : {}) }, orderBy: { createdAt: 'asc' }, take: PER_RUN });
    const ready = new Map<string, boolean>();
    let sent = 0;
    for (const row of rows) {
      if (!ready.has(row.jobSeekerId)) ready.set(row.jobSeekerId, await this.apply.ready(row.jobSeekerId));
      if (!ready.get(row.jobSeekerId)) continue;
      try {
        await this.interests.sendKept(row.accountId, row.vacancyId, row.jobSeekerId);
        await this.settle(row.id, 'sent', null);
        sent += 1;
      } catch (error) {
        const code = error instanceof CustomerApiError ? (error.getResponse() as { code?: string }).code : null;
        if (code && ENDS_IT.includes(code)) await this.settle(row.id, 'dropped', code === CUSTOMER_ERROR_CODES.WORK_NOT_ADDED ? 'work_not_added' : 'job_gone');
        else this.logger.warn(`A kept application could not be sent yet: ${(error as Error).message}`);
      }
    }
    return sent;
  }

  private settle(id: string, status: string, droppedReason: string | null) {
    return this.prisma.appHeldApplication.updateMany({ where: { id, status: 'waiting' }, data: { status, droppedReason, settledAt: this.clock.now() } });
  }

  private async mine(accountId: string, profileId: string): Promise<string> {
    if (!(await this.apply.on())) throw featureOff();
    return (await this.scope.profile(accountId, profileId, 'job_seeker')).jobSeekerId!;
  }

  private async load(jobSeekerId: string) {
    await this.sendKept(jobSeekerId);
    await this.meetings.refresh({ jobSeekerId });
    const [pairs, held, meetings] = await Promise.all([
      this.prisma.matchInterest.findMany({
        where: { jobSeekerId, OR: [{ seekerSaidAt: { not: null } }, { businessSaidAt: { not: null } }] }, orderBy: { updatedAt: 'desc' }, take: 200,
        select: { id: true, vacancyId: true, status: true, closedReason: true, seekerSaidAt: true, businessSaidAt: true, vacancy: { select: { status: true } } },
      }),
      this.prisma.appHeldApplication.findMany({ where: { jobSeekerId, status: { in: ['waiting', 'dropped'] } }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.appMeeting.findMany({
        where: { jobSeekerId, status: { notIn: ['waiting_payment', 'cancelled'] } }, orderBy: { createdAt: 'desc' },
        select: { id: true, matchInterestId: true, status: true, interviewId: true, timeChosen: true, seekerAskedAt: true, bookedAt: true, seekerAnswer: true },
      }),
    ]);
    const latest = new Map<string, Meeting>();
    for (const m of meetings) if (!latest.has(m.matchInterestId)) latest.set(m.matchInterestId, m);
    const applications = [];
    const invites = [];
    for (const row of pairs) {
      const meeting = latest.get(row.id) ?? null;
      if (row.seekerSaidAt === null && !meeting) {
        // A business tapped Interested in him and he has not answered: an invitation without times yet.
        if (row.status === 'open' && ['open', 'pending_tl_check'].includes(row.vacancy.status)) invites.push({ jobId: row.vacancyId, at: row.businessSaidAt! });
        continue;
      }
      applications.push({ jobId: row.vacancyId, appliedAt: row.seekerSaidAt, invited: row.seekerSaidAt === null, meeting, ...stageOf(row, meeting, ['open', 'pending_tl_check'].includes(row.vacancy.status)) });
    }
    return { applications, invites, held };
  }

  /** Everything he applied to, by step, with the jobs to compare where a business accepted him. */
  async list(accountId: string, profileId: string) {
    const jobSeekerId = await this.mine(accountId, profileId);
    const { applications, invites, held } = await this.load(jobSeekerId);
    const starts = new Map((await this.prisma.interview.findMany({
      where: { id: { in: applications.map((a) => a.meeting?.interviewId).filter((id): id is string => Boolean(id)) } }, select: { id: true, slotStartsAt: true },
    })).map((row) => [row.id, row.slotStartsAt]));
    const cards = await this.matching.appCardsFor(
      jobSeekerId, [...new Set([...applications.map((a) => a.jobId), ...invites.map((i) => i.jobId), ...held.map((h) => h.vacancyId)])], { freeMatching: await appInterviewsOn(this.switches) },
    );
    const job = (id: string) => this.jobCard(cards.get(id));
    const waiting = held.filter((h) => h.status === 'waiting');
    const rows = [
      ...waiting.map((h) => ({ jobId: h.vacancyId, job: job(h.vacancyId), stage: 'held' as ApplicationStage, result: null as string | null, invited: false, appliedAt: h.createdAt as Date | null, acceptedAt: null as Date | null, startsAt: null as Date | null, meetingId: null as string | null, canTakeBack: true })),
      ...applications.map((a) => ({
        jobId: a.jobId, job: job(a.jobId), stage: a.stage, result: a.result, invited: a.invited, appliedAt: a.appliedAt,
        acceptedAt: a.meeting?.seekerAskedAt ?? null,
        startsAt: a.stage === 'booked' || a.stage === 'result' ? (a.meeting?.interviewId ? starts.get(a.meeting.interviewId) ?? null : a.meeting?.bookedAt ? a.meeting.timeChosen : null) : null,
        /** For the interview's own steps (pick a time, free times, say no, call, answer): `matches[]` has the same id. */
        meetingId: a.meeting?.id ?? null,
        canTakeBack: a.stage === 'sent',
      })),
    ];
    const count = (stage: ApplicationStage) => rows.filter((row) => row.stage === stage).length;
    return {
      counts: { all: rows.length, held: count('held'), sent: count('sent'), accepted: count('accepted'), booked: count('booked'), results: count('result') },
      applications: rows,
      /** Two or more businesses accepted him: the best paid first. Meeting one or all is his choice. */
      compare: rows.filter((row) => row.stage === 'accepted').sort((a, b) => (b.job?.salaryMaxPaise ?? 0) - (a.job?.salaryMaxPaise ?? 0)).map((row) => row.jobId),
      invites: invites.map((i) => ({ jobId: i.jobId, job: job(i.jobId), invitedAt: i.at })),
      /** Kept applications that could not be sent, once the fee and the ID were done. */
      notSent: held.filter((h) => h.status === 'dropped').map((h) => ({ jobId: h.vacancyId, job: job(h.vacancyId), why: h.droppedReason, at: h.settledAt })),
    };
  }

  private jobCard(job: AppJob | undefined) {
    if (!job) return null;
    return {
      trade: job.trade, roleTitle: job.roleTitle, businessKind: job.businessKind, area: job.area, distanceKm: job.distanceKm, salaryMinPaise: job.salaryMinPaise, salaryMaxPaise: job.salaryMaxPaise,
      shift: job.shift, workingHours: job.workingHours, weeklyOff: job.weeklyOff, extras: job.extras, startDate: job.startDate,
    };
  }

  /** "Take back application", until the business accepted it. */
  async takeBack(accountId: string, profileId: string, jobId: string) {
    const jobSeekerId = await this.mine(accountId, profileId);
    const kept = await this.prisma.appHeldApplication.updateMany({ where: { jobSeekerId, vacancyId: jobId, status: 'waiting' }, data: { status: 'taken_back', settledAt: this.clock.now() } });
    const pair = await this.prisma.matchInterest.findUnique({ where: { vacancyId_jobSeekerId: { vacancyId: jobId, jobSeekerId } }, select: { seekerSaidAt: true } });
    if (!pair?.seekerSaidAt) {
      if (kept.count === 0) throw notAllowed('There is no application to take back');
      return { takenBack: true };
    }
    await this.interests.withdrawJobInterest(accountId, profileId, jobId);
    return { takenBack: true };
  }

  /** The numbers on a Home page. */
  async homeCounts(accountId: string, profileId: string) {
    if (!(await this.apply.on())) throw featureOff();
    const profile = await this.scope.profile(accountId, profileId);
    if (profile.kind === 'job_seeker') {
      const { applications, invites, held } = await this.load(profile.jobSeekerId!);
      const count = (stage: ApplicationStage) => applications.filter((a) => a.stage === stage).length;
      const waiting = held.filter((h) => h.status === 'waiting').length;
      return { kind: 'job_seeker', applications: { all: applications.length + waiting, held: waiting, sent: count('sent'), accepted: count('accepted'), booked: count('booked'), results: count('result') }, invites: invites.length };
    }
    if (profile.kind !== 'business') throw notAllowed('A referral partner has these numbers on their own Home');
    const { vacancies } = await this.interests.peopleCounts(accountId, profileId);
    const { matches } = await this.meetings.matches(accountId, profileId);
    const states = matches.map((match) => match.meeting?.state).filter((state): state is string => Boolean(state));
    const among = (...wanted: string[]) => states.filter((state) => wanted.includes(state)).length;
    return {
      kind: 'business',
      openVacancies: vacancies.length,
      applied: vacancies.reduce((sum, v) => sum + v.theyInterested + v.both, 0),
      interviews: { waiting: among('waiting_payment', 'waiting_seeker', 'needs_times'), fixed: among('booked'), answerDue: among('answer_due'), done: among('waiting_other_answer', 'check', 'selected', 'not_selected', 'no_show') },
    };
  }
}

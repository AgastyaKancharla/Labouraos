import { randomBytes } from 'node:crypto';
import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { BusyGate } from '../../common/busy-gate';
import { IdService } from '../../common/id/id.service';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CustomerScopeService, type ScopedProfile } from '../../common/customer-auth/customer-scope.service';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { appInterviewsOn } from '../../common/customer-auth/app-interviews';
import { APP_JOBS_AND_PEOPLE_SWITCH } from '../../common/runtime-switch/runtime-switch.keys';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { CustomerNotificationService } from '../customer-notification/customer-notification.service';
import { agentForBusiness, agentForJobSeeker } from '../vacancy/interview-change';
import { MatchingService, matchPercent, type AppPerson } from '../vacancy/matching.service';
import { LIVE_MEETING } from '../app-meeting/app-meeting.rules';
import { AppApplyService } from '../app-blue/app-apply.service';
import { AppPhotoService } from '../app-blue/app-photo.service';
import { PASSED_ID_WHERE } from '../job-seeker/guarantee-start';
import { openMutualInterestTask } from '../vacancy/mutual-interest-task';

const HOUR_MS = 60 * 60 * 1000;
/** One list of people loads the whole matching pool, so an account may open it this many times an hour (pages count too). */
export const PEOPLE_VIEWS_PER_HOUR = 60;
const PEOPLE_VIEW_KIND = 'suitable_people_view';
const PAGE_MAX = 1000;
/** The home and the vacancy page count people for this many live vacancies, newest first. */
const COUNTED_VACANCIES = 10;
const COUNT_KEPT_MS = 5 * 60 * 1000;

/** AppMeeting.status of an interview that is over without a hire. */
const MEETING_OVER = ['not_taken', 'declined', 'cancelled', 'not_selected', 'no_show'];

export type InterestState = 'none' | 'you' | 'other_side' | 'both';
type Side = 'job_seeker' | 'business';
/** MatchInterest.closedReason of a "no" tapped in the app (switch app_pay_to_apply). Only these can be undone there. */
const SAID_NO: Record<Side, string> = { job_seeker: 'seeker:app_no', business: 'business:app_no' };
export const APPLIED_SORTS = ['match', 'nearest', 'experience'] as const;
export type AppliedSort = (typeof APPLIED_SORTS)[number];
type Said = { status: string; seekerSaidAt: Date | null; businessSaidAt: Date | null };

const VACANCY_SELECT = {
  id: true, code: true, city: true, tradeSkill: true, businessId: true, branchId: true,
  business: { select: { accountAgentId: true, leadCreatedByStaffId: true, phoneVerified: true } },
} satisfies Prisma.VacancySelect;
type VacancyRow = Prisma.VacancyGetPayload<{ select: typeof VACANCY_SELECT }>;

/** What one side sees. A pair staff closed is not shown at all, so it reads as "none". */
export function interestFor(side: Side, row: Said | null | undefined): InterestState {
  if (!row || row.status === 'closed') return 'none';
  if (row.seekerSaidAt && row.businessSaidAt) return 'both';
  const mine = side === 'job_seeker' ? row.seekerSaidAt : row.businessSaidAt;
  const other = side === 'job_seeker' ? row.businessSaidAt : row.seekerSaidAt;
  return mine ? 'you' : other ? 'other_side' : 'none';
}

function vacancyNotFound(): CustomerApiError {
  return new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.VACANCY_NOT_FOUND, 'Vacancy not found');
}

function noLongerSuitable(): CustomerApiError {
  return new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NO_LONGER_SUITABLE, 'This is no longer a match. Open the list again.');
}

/**
 * "Jobs for me", "People for my vacancy" and "Interested" in the Laboura app (docs/customer-app-api.md §24; CEO switch
 * app_jobs_and_people, off by default: 404 FEATURE_OFF and nothing is read or written). The lists come from the staff
 * matcher's own rules (MatchingService); a job seeker never learns which business it is, a business never gets more than a
 * first name. When both said Interested ONE follow-up task goes to an agent, who calls both and books the interview as
 * today. Nothing here books, shares a number, counts a hit, touches a refund or limits what staff can offer.
 */
@Injectable()
export class CustomerInterestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ids: IdService,
    private readonly audit: AuditService,
    private readonly clock: CustomerAuthClock,
    private readonly scope: CustomerScopeService,
    private readonly matching: MatchingService,
    private readonly switches: RuntimeSwitchService,
    private readonly notifications: CustomerNotificationService,
    /** The new app (§30.2, §30.3); absent in a test that builds only this service: both then read as off. */
    @Optional() private readonly apply?: AppApplyService,
    @Optional() private readonly photos?: AppPhotoService,
  ) {}

  /** The jobs lists worked out at the same moment; the rest wait their turn (load test, 27 Dec 2026). */
  private readonly jobsGate = new BusyGate(6, 300);

  // ─── Job seeker ───────────────────────────────────────────────────────

  async suitableJobs(accountId: string, profileId: string, pageText: unknown) {
    await this.assertOn();
    const page = pageOf(pageText);
    const jobSeekerId = await this.ownJobSeeker(accountId, profileId);
    const rows = await this.prisma.matchInterest.findMany({
      where: { jobSeekerId },
      select: { id: true, vacancyId: true, status: true, seekerSaidAt: true, businessSaidAt: true },
    });
    const freeMatching = await appInterviewsOn(this.switches);
    const over = freeMatching ? await this.pairsOver({ jobSeekerId }) : new Set<string>();
    const list = await this.jobsGate.run(() => this.matching.appJobsForSeeker(jobSeekerId, {
      page,
      freeMatching,
      hiddenVacancyIds: rows.filter((r) => r.status === 'closed' || over.has(r.id)).map((r) => r.vacancyId),
      firstVacancyIds: rows.filter((r) => interestFor('job_seeker', r) === 'other_side').map((r) => r.vacancyId),
    }));
    const byVacancy = new Map(rows.map((r) => [r.vacancyId, r]));
    // Written out field by field: nothing else about the business or the vacancy can slip through.
    const card = (job: (typeof list.jobs)[number]) => ({
      id: job.vacancyId,
      trade: job.trade,
      roleTitle: job.roleTitle,
      businessKind: job.businessKind,
      area: job.area,
      salaryMinPaise: job.salaryMinPaise,
      salaryMaxPaise: job.salaryMaxPaise,
      shift: job.shift,
      workingHours: job.workingHours,
      weeklyOff: job.weeklyOff,
      extras: job.extras,
      distanceKm: job.distanceKm,
      fits: job.fits,
      notes: job.notes,
      // §30.2, for older apps nothing changes: new fields only.
      parts: job.parts,
      matchPercent: matchPercent(job.parts),
      experienceYears: job.experienceYears,
      openings: job.openings,
      startDate: job.startDate,
      postedAt: job.postedAt,
      interest: interestFor('job_seeker', byVacancy.get(job.vacancyId)),
    });
    return {
      page: list.page,
      pageSize: list.pageSize,
      total: list.total,
      waiting: list.waiting,
      canSayInterested: list.canSayInterested,
      almost: list.almost ?? [],
      jobs: list.jobs.map(card),
      /** Only when no job of his works is open to him: jobs of other works. "Interested" there needs the work added first. */
      otherOpenings: (list.otherOpenings ?? []).map(card),
    };
  }

  async sayJobInterest(accountId: string, profileId: string, jobId: string): Promise<{ interest: InterestState }> {
    await this.assertOn();
    await this.assertNotDeleting(accountId);
    const jobSeekerId = await this.ownJobSeeker(accountId, profileId);
    return this.say('job_seeker', accountId, await this.vacancyById(jobId), jobSeekerId);
  }

  /** A kept application whose fee and ID check are done now (CustomerApplicationsService). */
  async sendKept(accountId: string, vacancyId: string, jobSeekerId: string): Promise<{ interest: InterestState }> {
    await this.assertOn();
    return this.say('job_seeker', accountId, await this.vacancyById(vacancyId), jobSeekerId);
  }

  async withdrawJobInterest(accountId: string, profileId: string, jobId: string): Promise<{ interest: InterestState }> {
    await this.assertOn();
    await this.assertNotDeleting(accountId);
    const jobSeekerId = await this.ownJobSeeker(accountId, profileId);
    return this.withdraw('job_seeker', accountId, await this.vacancyById(jobId), jobSeekerId);
  }

  // ─── Business ─────────────────────────────────────────────────────────

  async suitablePeople(accountId: string, profileId: string, vacancyId: string, pageText: unknown, applied?: unknown) {
    await this.assertOn();
    const page = pageOf(pageText);
    const vacancy = await this.ownVacancy(await this.scope.profile(accountId, profileId, 'business'), vacancyId);
    await this.claimPeopleView(accountId);
    const freeMatching = await appInterviewsOn(this.switches);
    const over = freeMatching ? await this.pairsOver({ vacancyId: vacancy.id }) : new Set<string>();
    const pairs = await this.prisma.matchInterest.findMany({ where: { vacancyId: vacancy.id }, select: { id: true, status: true, jobSeekerId: true, seekerSaidAt: true } });
    const applyOn = await this.applyOn();
    // "People who suit" beside "People who applied": ?applied=no leaves out who already applied.
    const leaveApplied = applyOn && applied === 'no';
    const hidden = pairs.filter((r) => r.status === 'closed' || over.has(r.id) || (leaveApplied && r.seekerSaidAt !== null)).map((r) => r.jobSeekerId);
    const list = await this.matching.appPeopleForVacancy(vacancy.id, { page, freeMatching, hiddenJobSeekerIds: hidden });
    const extra = await this.extraOf(list.people.map((person) => person.jobSeekerId), applyOn);
    const people = [];
    for (const person of list.people) {
      const row = await this.ensureRow(vacancy, person.jobSeekerId);
      people.push(this.personCard(person, row, extra));
    }
    return { page: list.page, pageSize: list.pageSize, total: list.total, waiting: list.waiting, people };
  }

  /**
   * How many people each live vacancy has (owner, 27 Dec 2026: "where do they see the job seekers?"): counts only, nobody's
   * details, no row made and nothing counted against the hourly limit of the lists. The number who suit is kept five minutes.
   */
  async peopleCounts(accountId: string, profileId: string) {
    await this.assertOn();
    const profile = await this.scope.profile(accountId, profileId, 'business');
    const vacancies = await this.prisma.vacancy.findMany({
      where: { businessId: profile.businessId!, ...(profile.branchId ? { branchId: profile.branchId } : {}), status: { in: ['open', 'pending_tl_check'] } },
      orderBy: { createdAt: 'desc' },
      take: COUNTED_VACANCIES,
      select: { id: true, updatedAt: true },
    });
    const freeMatching = await appInterviewsOn(this.switches);
    const pairs = await this.prisma.matchInterest.findMany({
      where: { vacancyId: { in: vacancies.map((v) => v.id) } },
      select: { id: true, vacancyId: true, status: true, jobSeekerId: true, seekerSaidAt: true, businessSaidAt: true },
    });
    const counts = [];
    for (const vacancy of vacancies) {
      const over = freeMatching ? await this.pairsOver({ vacancyId: vacancy.id }) : new Set<string>();
      const mine = pairs.filter((p) => p.vacancyId === vacancy.id);
      const alive = mine.filter((p) => p.status !== 'closed' && !over.has(p.id));
      const count = (state: InterestState) => alive.filter((p) => interestFor('business', p) === state).length;
      const both = count('both');
      counts.push({
        vacancyId: vacancy.id,
        /** People to look through: those both sides already said yes to are under Interviews. */
        suit: Math.max(0, (await this.suitCount(vacancy, freeMatching, mine.filter((p) => !alive.includes(p)).map((p) => p.jobSeekerId))) - both),
        theyInterested: count('other_side'),
        youInterested: count('you'),
        both,
      });
    }
    return { vacancies: counts };
  }

  // ─── "People who applied" (docs §30.2, switch app_pay_to_apply) ───────

  private async applyOn(): Promise<boolean> {
    return (await this.apply?.on()) ?? false;
  }

  private async assertApplyOn(): Promise<void> {
    if (!(await this.applyOn())) throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.FEATURE_OFF, 'This is not available yet');
  }

  /** What only the new app gets: who passed the ID check, and the blurred photo. */
  private async extraOf(jobSeekerIds: string[], applyOn: boolean): Promise<{ applyOn: boolean; verified: Set<string>; photos: Map<string, string> | null }> {
    const [passed, photosOn] = await Promise.all([
      applyOn && jobSeekerIds.length ? this.prisma.identityVerification.findMany({ where: { jobSeekerId: { in: jobSeekerIds }, ...PASSED_ID_WHERE }, select: { jobSeekerId: true } }) : [],
      this.photos?.on() ?? false,
    ]);
    return { applyOn, verified: new Set(passed.map((row) => row.jobSeekerId)), photos: photosOn ? await this.photos!.blurredUrls(jobSeekerIds) : null };
  }

  /** Written out field by field: nothing else about the person can slip through. */
  private personCard(person: AppPerson, row: Said & { ref: string }, extra: { applyOn: boolean; verified: Set<string>; photos: Map<string, string> | null }) {
    return {
      ref: row.ref,
      firstName: person.firstName,
      age: person.age,
      trade: person.trade,
      yearsExperience: person.yearsExperience,
      languages: person.languages,
      distanceKm: person.distanceKm,
      shift: person.shift,
      fits: person.fits,
      notes: person.notes,
      availableFrom: person.availableFrom,
      wants: person.wants,
      interest: interestFor('business', row),
      parts: person.parts,
      matchPercent: matchPercent(person.parts),
      ...(extra.applyOn ? { wantedPayPaise: person.wantedPayPaise, verified: extra.verified.has(person.jobSeekerId), appliedAt: row.seekerSaidAt } : {}),
      ...(extra.photos ? { photoBlurredUrl: extra.photos.get(person.jobSeekerId) ?? null } : {}),
    };
  }

  /** Everyone who applied to this vacancy and is still looked at: not said no to, no interview that is over. */
  async applied(accountId: string, profileId: string, vacancyId: string, sortText: unknown) {
    await this.assertOn();
    await this.assertApplyOn();
    const sort = (APPLIED_SORTS as readonly unknown[]).includes(sortText) ? (sortText as AppliedSort) : 'match';
    const vacancy = await this.ownVacancy(await this.scope.profile(accountId, profileId, 'business'), vacancyId);
    await this.claimPeopleView(accountId);
    const [pairs, over, live] = await Promise.all([
      this.prisma.matchInterest.findMany({ where: { vacancyId: vacancy.id } }),
      this.pairsOver({ vacancyId: vacancy.id }),
      this.prisma.appMeeting.findMany({ where: { vacancyId: vacancy.id, status: { in: LIVE_MEETING } }, select: { matchInterestId: true } }),
    ]);
    const mine = new Map(pairs.filter((row) => row.seekerSaidAt !== null && row.status !== 'closed' && !over.has(row.id)).map((row) => [row.jobSeekerId, row]));
    const picked = new Set(live.map((row) => row.matchInterestId));
    const gone = pairs.filter((row) => row.status === 'closed' || over.has(row.id)).map((row) => row.jobSeekerId);
    const [list, suit] = await Promise.all([
      this.matching.appPeopleForVacancy(vacancy.id, { page: 1, freeMatching: true, onlyJobSeekerIds: [...mine.keys()] }),
      this.suitCount(await this.prisma.vacancy.findUniqueOrThrow({ where: { id: vacancy.id }, select: { id: true, updatedAt: true } }), true, gone),
    ]);
    const extra = await this.extraOf(list.people.map((person) => person.jobSeekerId), true);
    const people = list.people.map((person) => ({
      ...this.personCard(person, mine.get(person.jobSeekerId)!, extra),
      /** An interview with this person is under way: see `matches` for where it stands. */
      picked: picked.has(mine.get(person.jobSeekerId)!.id),
    }));
    const far = (km: number | null) => km ?? Number.MAX_SAFE_INTEGER;
    people.sort((a, b) => (sort === 'nearest' ? far(a.distanceKm) - far(b.distanceKm) : sort === 'experience' ? (b.yearsExperience ?? 0) - (a.yearsExperience ?? 0) : b.matchPercent - a.matchPercent || far(a.distanceKm) - far(b.distanceKm))
      || (a.appliedAt?.getTime() ?? 0) - (b.appliedAt?.getTime() ?? 0));
    return { waiting: list.waiting, sort, counts: { applied: people.length, suit: Math.max(0, suit - people.length) }, people };
  }

  /** One person of this vacancy, by the ref of a list. */
  async person(accountId: string, profileId: string, vacancyId: string, ref: string) {
    await this.assertOn();
    await this.assertApplyOn();
    const vacancy = await this.ownVacancy(await this.scope.profile(accountId, profileId, 'business'), vacancyId);
    await this.claimPeopleView(accountId);
    const jobSeekerId = await this.jobSeekerOfRef(vacancy.id, ref);
    const row = await this.prisma.matchInterest.findUniqueOrThrow({ where: { vacancyId_jobSeekerId: { vacancyId: vacancy.id, jobSeekerId } } });
    const list = await this.matching.appPeopleForVacancy(vacancy.id, { page: 1, freeMatching: true, onlyJobSeekerIds: [jobSeekerId] });
    const person = list.people[0];
    if (!person || row.status === 'closed') throw noLongerSuitable();
    const picked = await this.prisma.appMeeting.count({ where: { matchInterestId: row.id, status: { in: LIVE_MEETING } } });
    return { ...this.personCard(person, row, await this.extraOf([jobSeekerId], true)), picked: picked > 0 };
  }

  /** "No, not this one" and "No, thanks", with Undo. The two leave each other's lists for this vacancy only; nobody gets a hit. */
  async sayNo(accountId: string, profileId: string, vacancyId: string, ref: string | null, no: boolean) {
    await this.assertOn();
    await this.assertApplyOn();
    await this.assertNotDeleting(accountId);
    const side: Side = ref === null ? 'job_seeker' : 'business';
    const vacancy = side === 'business' ? await this.ownVacancy(await this.scope.profile(accountId, profileId, 'business'), vacancyId) : await this.vacancyById(vacancyId);
    const jobSeekerId = ref === null ? await this.ownJobSeeker(accountId, profileId) : await this.jobSeekerOfRef(vacancy.id, ref);
    const row = await this.prisma.matchInterest.findUnique({ where: { vacancyId_jobSeekerId: { vacancyId: vacancy.id, jobSeekerId } } });
    if (!row) throw noLongerSuitable();
    if (!no) {
      const both = row.seekerSaidAt !== null && row.businessSaidAt !== null;
      await this.prisma.matchInterest.updateMany({ where: { id: row.id, status: 'closed', closedReason: SAID_NO[side] }, data: { status: both ? 'both_yes' : 'open', closedReason: null } });
      return { no: (await this.prisma.matchInterest.findUniqueOrThrow({ where: { id: row.id }, select: { status: true } })).status === 'closed' };
    }
    if (row.status === 'closed') return { no: true };
    if (await this.prisma.appMeeting.count({ where: { matchInterestId: row.id, status: { in: LIVE_MEETING } } })) {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.MEETING_CHANGED, 'An interview is under way for these two. Answer there.');
    }
    await this.prisma.matchInterest.updateMany({ where: { id: row.id, status: { in: ['open', 'both_yes'] } }, data: { status: 'closed', closedReason: SAID_NO[side] } });
    const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: jobSeekerId }, select: { code: true } });
    await this.log(accountId, 'customer.app_said_no', vacancy, { side, jobSeekerCode: seeker?.code ?? null });
    return { no: true };
  }

  private readonly suits = new Map<string, { until: number; key: string; total: number }>();

  private async suitCount(vacancy: { id: string; updatedAt: Date }, freeMatching: boolean, hidden: string[]): Promise<number> {
    const now = this.clock.now().getTime();
    const key = `${vacancy.updatedAt.getTime()}:${freeMatching}:${hidden.length}`;
    const kept = this.suits.get(vacancy.id);
    if (kept && kept.until > now && kept.key === key) return kept.total;
    const { total } = await this.matching.appPeopleForVacancy(vacancy.id, { page: 1, freeMatching, hiddenJobSeekerIds: hidden });
    if (this.suits.size >= 2000) this.suits.clear();
    this.suits.set(vacancy.id, { until: now + COUNT_KEPT_MS, key, total });
    return total;
  }

  async sayPersonInterest(accountId: string, profileId: string, vacancyId: string, ref: string): Promise<{ interest: InterestState }> {
    await this.assertOn();
    await this.assertNotDeleting(accountId);
    const vacancy = await this.ownVacancy(await this.scope.profile(accountId, profileId, 'business'), vacancyId);
    return this.say('business', accountId, vacancy, await this.jobSeekerOfRef(vacancy.id, ref));
  }

  async withdrawPersonInterest(accountId: string, profileId: string, vacancyId: string, ref: string): Promise<{ interest: InterestState }> {
    await this.assertOn();
    await this.assertNotDeleting(accountId);
    const vacancy = await this.ownVacancy(await this.scope.profile(accountId, profileId, 'business'), vacancyId);
    return this.withdraw('business', accountId, vacancy, await this.jobSeekerOfRef(vacancy.id, ref));
  }

  // ─── Both sides ───────────────────────────────────────────────────────

  /** Saves one side's Interested. Said again: the same answer and nothing new. The second side's yes makes the one task. */
  private async say(side: Side, accountId: string, vacancy: VacancyRow, jobSeekerId: string): Promise<{ interest: InterestState }> {
    const before = await this.prisma.matchInterest.findUnique({
      where: { vacancyId_jobSeekerId: { vacancyId: vacancy.id, jobSeekerId } },
      select: { status: true, seekerSaidAt: true, businessSaidAt: true },
    });
    if (before?.status === 'closed') throw noLongerSuitable();
    const known = interestFor(side, before);
    if (known === 'you' || known === 'both') return { interest: known };

    // The pair must still pass the staff matcher's own rules at this moment.
    // Paid interviews on (switch app_interviews): Interested is free, before any fee or ID check, and nobody is given a task.
    const paidInterviews = await appInterviewsOn(this.switches);
    const check = await this.matching.appPairCheck(vacancy.id, jobSeekerId, { freeMatching: paidInterviews });
    if (side === 'job_seeker' && check === 'sign_up_not_finished') {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.SIGN_UP_NOT_FINISHED, 'Finish your sign-up first. Then you can tap Interested.');
    }
    if (side === 'job_seeker' && check === 'work_not_added') {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.WORK_NOT_ADDED, 'Add this work to your details first. Then you can tap Interested.');
    }
    if (check !== 'suitable') throw noLongerSuitable();
    // Switch app_pay_to_apply: the fee and the ID check first. The tap is kept and sent when both are done (409 PAY_FIRST / ID_FIRST).
    if (side === 'job_seeker') await this.apply?.assertMayApply(accountId, jobSeekerId, vacancy.id);

    const now = this.clock.now();
    const { id } = await this.ensureRow(vacancy, jobSeekerId);
    const seeker = await this.prisma.jobSeeker.findUniqueOrThrow({
      where: { id: jobSeekerId },
      select: { code: true, assignedStaffId: true, registeredByStaffId: true, phoneVerified: true, customerProfiles: { where: { status: 'active' }, select: { id: true }, take: 1 } },
    });
    const saved = await this.prisma.$transaction(async (tx) => {
      // The row is locked, so two taps at the same moment (his and theirs) are taken one after the other.
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "MatchInterest" WHERE "id" = ${id} FOR UPDATE`);
      const row = await tx.matchInterest.findUnique({ where: { id } });
      if (!row || row.status === 'closed') throw noLongerSuitable();
      const state = interestFor(side, row);
      if (state === 'you' || state === 'both') return { interest: state, isNew: false, taskCode: null };
      if (side === 'job_seeker') {
        await tx.matchInterest.update({ where: { id }, data: { seekerSaidAt: now, seekerAccountId: accountId, seekerSaidBy: 'app' } });
      } else {
        await tx.matchInterest.update({ where: { id }, data: { businessSaidAt: now, businessAccountId: accountId, businessSaidBy: 'app' } });
      }
      if (state === 'none') {
        // He gave his permission on our link and has no app: nobody would ever answer. An agent calls him.
        if (side === 'business' && seeker.customerProfiles?.length === 0) {
          const task = await openMutualInterestTask(tx, this.ids, {
            vacancyId: vacancy.id, vacancyCode: vacancy.code, trade: vacancy.tradeSkill, jobSeekerId,
            assignedStaffId: agentForJobSeeker(seeker, agentForBusiness(vacancy.business, null)), onlyBusiness: true, now,
          });
          await tx.matchInterest.update({ where: { id }, data: { followUpTaskId: task.id } });
          return { interest: 'you' as const, isNew: true, taskCode: task.code };
        }
        return { interest: 'you' as const, isNew: true, taskCode: null };
      }
      if (paidInterviews) {
        await tx.matchInterest.update({ where: { id }, data: { status: 'both_yes' } });
        return { interest: 'both' as const, isNew: true, taskCode: null };
      }
      const task = await openMutualInterestTask(tx, this.ids, {
        vacancyId: vacancy.id,
        vacancyCode: vacancy.code,
        trade: vacancy.tradeSkill,
        jobSeekerId,
        // His agent (assigned, else who registered him), else the business's (account agent, else lead creator).
        // Both signed up in the app and nobody has an agent: the sign-up desk's sweep hands it out within minutes
        // (SignupTrackerService.takeUnassignedInterests).
        assignedStaffId: agentForJobSeeker(seeker, agentForBusiness(vacancy.business, null)),
        unproven: !seeker.phoneVerified || !vacancy.business.phoneVerified,
        now,
      });
      await tx.matchInterest.update({ where: { id }, data: { status: 'both_yes', followUpTaskId: task.id } });
      return { interest: 'both' as const, isNew: true, taskCode: task.code };
    });
    if (!saved.isNew) return { interest: saved.interest };

    await this.log(accountId, 'customer.interest_said', vacancy, { side, jobSeekerCode: seeker.code });
    if (saved.interest === 'both') {
      await this.log(accountId, 'customer.interest_both', vacancy, { jobSeekerCode: seeker.code, followUpTaskCode: saved.taskCode });
    }
    // In-app messages (never a name or a number), once per pair and side; a problem here never fails the tap.
    const toSeeker = { jobSeekerId };
    const toBusiness = { businessId: vacancy.businessId, branchId: vacancy.branchId };
    const data = { vacancyId: vacancy.id };
    if (saved.interest === 'both') {
      const bothKind = paidInterviews ? 'meeting_match' as const : 'interest_both' as const;
      await this.notifications.notifySafely(toSeeker, bothKind, {}, { dedupeKey: `interest-both:${id}:job_seeker`, data });
      await this.notifications.notifySafely(toBusiness, bothKind, {}, { dedupeKey: `interest-both:${id}:business`, data });
    } else if (side === 'business') {
      await this.notifications.notifySafely(toSeeker, 'interest_from_business', {}, { dedupeKey: `interest-one:${id}:job_seeker`, data });
    } else {
      await this.notifications.notifySafely(toBusiness, 'interest_from_job_seeker', {}, { dedupeKey: `interest-one:${id}:business`, data });
    }
    return { interest: saved.interest };
  }

  /** Takes one side's Interested back, only while the other side has not said it too. */
  private async withdraw(side: Side, accountId: string, vacancy: VacancyRow, jobSeekerId: string): Promise<{ interest: InterestState }> {
    const found = await this.prisma.matchInterest.findUnique({
      where: { vacancyId_jobSeekerId: { vacancyId: vacancy.id, jobSeekerId } },
      select: { id: true },
    });
    if (!found) return { interest: 'none' };
    const saved = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "MatchInterest" WHERE "id" = ${found.id} FOR UPDATE`);
      const row = await tx.matchInterest.findUnique({ where: { id: found.id } });
      const state = interestFor(side, row);
      if (state === 'both') {
        throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.ALREADY_BOTH, 'Both of you said Interested. Laboura will call you: tell us on the call if you changed your mind.');
      }
      if (state !== 'you') return { interest: state, changed: false };
      if (side === 'job_seeker') {
        await tx.matchInterest.update({ where: { id: found.id }, data: { seekerSaidAt: null, seekerAccountId: null, seekerSaidBy: null } });
      } else {
        await tx.matchInterest.update({ where: { id: found.id }, data: { businessSaidAt: null, businessAccountId: null, businessSaidBy: null } });
      }
      return { interest: 'none' as const, changed: true };
    });
    if (saved.changed) {
      const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: jobSeekerId }, select: { code: true } });
      await this.log(accountId, 'customer.interest_withdrawn', vacancy, { side, jobSeekerCode: seeker?.code ?? null });
    }
    return { interest: saved.interest };
  }

  // ─── Helpers ──────────────────────────────────────────────────────────

  private async assertOn(): Promise<void> {
    if (!(await this.switches.isOn(APP_JOBS_AND_PEOPLE_SWITCH))) {
      throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.FEATURE_OFF, 'This is not available yet');
    }
  }

  private async assertNotDeleting(accountId: string): Promise<void> {
    const account = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { status: true } });
    if (account.status === 'deletion_requested') {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.DELETION_PENDING, 'This account is being deleted. Cancel the deletion first.');
    }
  }

  private async ownJobSeeker(accountId: string, profileId: string): Promise<string> {
    return (await this.scope.profile(accountId, profileId, 'job_seeker')).jobSeekerId!;
  }

  private async vacancyById(vacancyId: string): Promise<VacancyRow> {
    const vacancy = typeof vacancyId === 'string' && vacancyId.length <= 64
      ? await this.prisma.vacancy.findUnique({ where: { id: vacancyId }, select: VACANCY_SELECT })
      : null;
    if (!vacancy) throw vacancyNotFound();
    return vacancy;
  }

  /** The caller's own business only; a branch profile only its branch (the rule of CustomerHiringService). */
  private async ownVacancy(profile: ScopedProfile, vacancyId: string): Promise<VacancyRow> {
    const vacancy = typeof vacancyId === 'string' && vacancyId.length <= 64
      ? await this.prisma.vacancy.findFirst({
          where: {
            AND: [
              { OR: [{ id: vacancyId }, { code: vacancyId }] },
              { businessId: profile.businessId!, ...(profile.branchId ? { branchId: profile.branchId } : {}) },
            ],
          },
          select: VACANCY_SELECT,
        })
      : null;
    if (!vacancy) throw vacancyNotFound();
    return vacancy;
  }

  /** The person behind a ref, for this vacancy only. An unknown ref (or a person since removed) reads as "no longer a match". */
  private async jobSeekerOfRef(vacancyId: string, ref: string): Promise<string> {
    const row = typeof ref === 'string' && ref.length <= 64
      ? await this.prisma.matchInterest.findFirst({ where: { ref, vacancyId }, select: { jobSeekerId: true } })
      : null;
    if (!row) throw noLongerSuitable();
    return row.jobSeekerId;
  }

  /** The pair's row, made on first use with its random ref (the ref never changes afterwards). */
  /**
   * The pairs whose interview is over (not taken, no, cancelled, not selected, did not come). They leave the lists to look
   * through, where they would still read "Both said yes"; what happened stays under Interviews and Hiring.
   */
  private async pairsOver(where: { jobSeekerId: string } | { vacancyId: string }): Promise<Set<string>> {
    const meetings = await this.prisma.appMeeting.findMany({ where, orderBy: { createdAt: 'asc' }, select: { matchInterestId: true, status: true } });
    const last = new Map(meetings.map((m) => [m.matchInterestId, m.status]));
    return new Set([...last].filter(([, status]) => MEETING_OVER.includes(status)).map(([id]) => id));
  }

  private async ensureRow(vacancy: { id: string; businessId: string }, jobSeekerId: string) {
    const pair = { vacancyId_jobSeekerId: { vacancyId: vacancy.id, jobSeekerId } };
    const select = { id: true, ref: true, status: true, seekerSaidAt: true, businessSaidAt: true } as const;
    const existing = await this.prisma.matchInterest.findUnique({ where: pair, select });
    if (existing) return existing;
    try {
      return await this.prisma.matchInterest.create({
        data: { vacancyId: vacancy.id, jobSeekerId, businessId: vacancy.businessId, ref: randomBytes(18).toString('base64url') },
        select,
      });
    } catch (error) {
      // Made by another request at the same moment.
      if ((error as { code?: string })?.code !== 'P2002') throw error;
      return this.prisma.matchInterest.findUniqueOrThrow({ where: pair, select });
    }
  }

  /** At most PEOPLE_VIEWS_PER_HOUR lists of people an hour per account, counted like the other customer limits (rows go after a day). */
  private async claimPeopleView(accountId: string): Promise<void> {
    const now = this.clock.now();
    // Saved first and counted after, so many lists asked at the same moment count each other.
    const mine = await this.prisma.customerOtpAttempt.create({ data: { kind: PEOPLE_VIEW_KIND, accountId, createdAt: now }, select: { id: true } });
    const recent = await this.prisma.customerOtpAttempt.count({
      where: { kind: PEOPLE_VIEW_KIND, accountId, createdAt: { gte: new Date(now.getTime() - HOUR_MS) } },
    });
    if (recent > PEOPLE_VIEWS_PER_HOUR) {
      await this.prisma.customerOtpAttempt.deleteMany({ where: { id: mine.id } });
      throw new CustomerApiError(HttpStatus.TOO_MANY_REQUESTS, CUSTOMER_ERROR_CODES.LIMIT_REACHED, 'You opened this list many times. Try again in an hour.');
    }
  }

  /** Codes only: never a name, a number or the ref. */
  private async log(accountId: string, action: string, vacancy: VacancyRow, after: Record<string, unknown>): Promise<void> {
    await this.audit.log({
      actorId: `customer:${accountId}`,
      action,
      entityType: 'vacancy',
      entityCode: vacancy.code,
      city: vacancy.city,
      after,
      changedFields: ['appInterest'],
    });
  }
}

function pageOf(value: unknown): number {
  if (value === undefined || value === null || value === '') return 1;
  const page = typeof value === 'string' && /^\d{1,4}$/.test(value) ? Number(value) : 0;
  if (page < 1 || page > PAGE_MAX) {
    throw new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, `page must be a whole number from 1 to ${PAGE_MAX}`, { field: 'page' });
  }
  return page;
}

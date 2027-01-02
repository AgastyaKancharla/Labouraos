import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ConsentClock } from '../consent/consent-clock';
import { normaliseFirstHirePlan } from '../first-hire/first-hire.rules';
import { REFUND_FORFEITING_HIT_REASONS } from '../job-seeker/job-seeker-refund-guards';
import { PricingService } from '../pricing/pricing.service';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { istDayStartUtc } from '../telephony/call-agent-load';
import { loadTradeResolver } from '../trade/related-trades';
import { Board, CALL_BACK_DUE_STATES, DeskBoardService, experienceYears } from './desk-board.service';
import { workLabel, bothYesGap } from './desk-fit';
import { deskScope, DeskScope } from './desk-scope';
import { NOT_BANNED_SEEKER, SEEKER_NOT_BANNED } from '../../common/banned/not-banned';

const DAY_MS = 86_400_000;
export const INTERVIEW_TABS = ['today', 'upcoming', 'waiting', 'selected', 'noshows'] as const;
type InterviewTab = (typeof INTERVIEW_TABS)[number];
/** How long a no-show stays on its tab. The routine itself is 3 days. */
const NOSHOW_LIST_DAYS = 30;
export const NOSHOW_ROUTINE_DAYS = 3;

/** An IST calendar day (YYYY-MM-DD) as the UTC instant it starts. */
function dayStart(value: string, name: string): Date {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00+05:30`) : null;
  if (!at || Number.isNaN(at.getTime())) throw new BadRequestException(`${name} must be a date (YYYY-MM-DD)`);
  return at;
}
const distinct = <T>(rows: readonly T[]) => new Set(rows).size;

/**
 * The matchmaker desk's read side (owner, 28 Dec 2026). Counts are always of PEOPLE (or businesses), never of person and
 * vacancy pairs. No phone number (but the CEO's own desk has the job seeker's, 29 Dec 2026) and no money total is in any answer; job pay is work detail, not company money.
 */
@Injectable()
export class MatchDeskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reporting: ReportingScopeService,
    private readonly pricing: PricingService,
    private readonly clock: ConsentClock,
    private readonly boards: DeskBoardService,
  ) {}

  async summary(actor: JwtPayload, from?: string, to?: string) {
    const scope = await deskScope(this.prisma, this.reporting, actor);
    const now = this.clock.now();
    const start = from ? dayStart(from, 'from') : istDayStartUtc(now);
    const end = new Date((to ? dayStart(to, 'to') : istDayStartUtc(now)).getTime() + DAY_MS);
    const range = { gte: start, lt: end };
    const board = await this.boards.board(actor);
    const [calls, interests, interviews, joined, paidPlacements, noShows, toCallRows] = await Promise.all([
      this.prisma.callRecord.findMany({
        where: { direction: 'outbound', createdAt: range, OR: [{ purpose: 'match_call' }, { relatedType: 'vacancy-match' }] },
        select: { id: true, subjectType: true, subjectId: true, answered: true },
      }),
      this.prisma.matchInterest.findMany({
        where: { ...SEEKER_NOT_BANNED, OR: [{ seekerSaidAt: range }, { businessSaidAt: range }, { updatedAt: range }] },
        select: { jobSeekerId: true, businessId: true, vacancyId: true, seekerSaidAt: true, businessSaidAt: true, seekerAnswer: true, businessAnswer: true, closedReason: true, updatedAt: true },
      }),
      this.prisma.interview.findMany({
        where: { AND: [scope.interview, SEEKER_NOT_BANNED, { OR: [{ proposedAt: range }, { candidateArrivedAt: range }, { resultRecordedAt: range }] }] },
        select: { jobSeekerId: true, businessId: true, status: true, proposedAt: true, candidateArrivedAt: true, result: true, resultRecordedAt: true },
      }),
      this.prisma.placement.findMany({ where: { joinedDate: range, jobSeeker: scope.seeker }, select: { jobSeekerId: true } }),
      this.prisma.placement.findMany({ where: { paidAt: range, business: scope.business }, select: { businessId: true } }),
      this.prisma.jobSeekerHit.findMany({ where: { reason: 'interview_no_show', recordedAt: range, reversedAt: null, jobSeeker: scope.seeker }, select: { jobSeekerId: true } }),
      this.prisma.matchInterest.findMany({
        where: { ...SEEKER_NOT_BANNED, seekerSaidAt: { not: null }, businessSaidAt: null, status: { not: 'closed' }, vacancy: scope.vacancy },
        select: { businessId: true },
      }),
    ]);
    const seekerIds = await this.scopedSeekers(scope, [
      ...calls.filter((c) => c.subjectType === 'job_seeker').map((c) => c.subjectId!),
      ...interests.map((i) => i.jobSeekerId),
    ]);
    const businessIds = await this.scopedBusinesses(scope, [
      ...calls.filter((c) => c.subjectType === 'business').map((c) => c.subjectId!),
      ...interests.map((i) => i.businessId),
    ]);
    const inRange = (at: Date | null) => Boolean(at && at >= start && at < end);
    const seekerCalls = calls.filter((c) => c.subjectType === 'job_seeker' && seekerIds.has(c.subjectId!));
    const businessCalls = calls.filter((c) => c.subjectType === 'business' && businessIds.has(c.subjectId!));
    const mine = interests.filter((i) => seekerIds.has(i.jobSeekerId));
    const theirs = interests.filter((i) => businessIds.has(i.businessId));
    const saidYes = mine.filter((i) => inRange(i.seekerSaidAt));
    const callBacks = seekerCalls.length
      ? await this.prisma.contactOutcome.findMany({ where: { callRecordId: { in: seekerCalls.map((c) => c.id) }, outcome: 'call_back' }, select: { subjectId: true } })
      : [];
    const ownerNo = theirs.filter((i) => i.businessAnswer === 'no' && inRange(i.updatedAt));
    const reasons = new Map<string, number>();
    for (const i of ownerNo) {
      const reason = i.closedReason?.replace(/^business:/, '') ?? 'other';
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    }
    const toCall = await this.boards.callStates('job_seeker', [...board.fits.keys()], board.now);
    const refunds = await this.closeToRefundLists(scope);
    return {
      from: start,
      to: new Date(end.getTime() - 1),
      seekers: {
        called: distinct(seekerCalls.map((c) => c.subjectId)),
        pickedUp: distinct(seekerCalls.filter((c) => c.answered).map((c) => c.subjectId)),
        saidYes: distinct(saidYes.map((i) => i.jobSeekerId)),
        saidYesJobs: saidYes.length,
        saidNo: distinct(mine.filter((i) => i.seekerAnswer === 'no' && inRange(i.updatedAt)).map((i) => i.jobSeekerId)),
        callBack: distinct(callBacks.map((c) => c.subjectId)),
        ownerSaidYes: distinct(mine.filter((i) => inRange(i.businessSaidAt)).map((i) => i.jobSeekerId)),
        booked: distinct(interviews.filter((i) => inRange(i.proposedAt) && !['cancelled', 'rescheduled'].includes(i.status)).map((i) => i.jobSeekerId)),
        went: distinct(interviews.filter((i) => i.status !== 'no_show' && (inRange(i.candidateArrivedAt) || (i.result && inRange(i.resultRecordedAt)))).map((i) => i.jobSeekerId)),
        didNotGo: distinct([...interviews.filter((i) => i.status === 'no_show' && inRange(i.resultRecordedAt)).map((i) => i.jobSeekerId), ...noShows.map((h) => h.jobSeekerId)]),
        selected: distinct(interviews.filter((i) => i.result === 'selected' && inRange(i.resultRecordedAt)).map((i) => i.jobSeekerId)),
        joined: distinct(joined.map((p) => p.jobSeekerId)),
      },
      owners: {
        toCall: distinct(toCallRows.map((r) => r.businessId)),
        called: distinct(businessCalls.map((c) => c.subjectId)),
        pickedUp: distinct(businessCalls.filter((c) => c.answered).map((c) => c.subjectId)),
        saidYes: distinct(theirs.filter((i) => inRange(i.businessSaidAt)).map((i) => i.businessId)),
        saidNo: distinct(ownerNo.map((i) => i.businessId)),
        topNoReason: [...reasons].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
        booked: distinct(interviews.filter((i) => inRange(i.proposedAt) && !['cancelled', 'rescheduled'].includes(i.status)).map((i) => i.businessId)),
        selected: distinct(interviews.filter((i) => i.result === 'selected' && inRange(i.resultRecordedAt)).map((i) => i.businessId)),
        paid: distinct(paidPlacements.map((p) => p.businessId)),
      },
      closeToRefund: {
        businesses: { count: refunds.businesses.length, withoutOpenVacancy: refunds.businesses.filter((b) => !b.openVacancies).length, soonest: refunds.businesses.slice(0, 4) },
        jobSeekers: {
          count: refunds.jobSeekers.length,
          fewestDaysLeft: refunds.jobSeekers[0]?.daysLeft ?? null,
          withVacancy: refunds.jobSeekers.filter((s) => s.hasVacancy).length,
          withoutVacancy: refunds.jobSeekers.filter((s) => !s.hasVacancy).length,
        },
      },
      openWork: await this.openWork(board, [...toCall.values()].filter((s) => CALL_BACK_DUE_STATES.includes(s.state)).length),
    };
  }

  /** Tile D, "right now": open work, and the things to talk about on the calls (information only, never a gate). */
  private async openWork(board: Board, toCall: number) {
    const businesses = [...new Map(board.vacancies.map((v) => [v.business.id, v.business])).values()];
    const signed = await this.signed(businesses.map((b) => b.id));
    const ids = [...board.fits.keys()];
    const [paid, hits] = await Promise.all([this.boards.paid99(ids), this.boards.hits(ids)]);
    return {
      vacancies: board.vacancies.length,
      businesses: businesses.length,
      peopleNeeded: board.vacancies.reduce((n, v) => n + Math.max(1, v.headcount) - v.taken, 0),
      filled: board.vacancies.reduce((n, v) => n + v.taken, 0),
      peopleWhoFit: ids.length,
      toCall,
      vacanciesWithNobody: board.vacancies.filter((v) => !board.byVacancy.has(v.id)).length,
      businessesNotSigned: businesses.filter((b) => !signed.has(b.id)).length,
      businessesNotPaid499: businesses.filter((b) => !b.firstHirePaidAt).length,
      vacanciesNotConfirmed: board.vacancies.filter((v) => v.status !== 'open').length,
      peopleNotPaid99: ids.length - paid.size,
      peopleWithHit: hits.size,
    };
  }

  async byWork(actor: JwtPayload) {
    const board = await this.boards.board(actor);
    const ids = [...board.fits.keys()];
    const [paid, states, hits, yes] = await Promise.all([
      this.boards.paid99(ids),
      this.boards.callStates('job_seeker', ids, board.now),
      this.boards.hits(ids),
      this.prisma.matchInterest.findMany({ where: { ...SEEKER_NOT_BANNED, jobSeekerId: { in: ids }, seekerSaidAt: { not: null }, status: { not: 'closed' } }, select: { jobSeekerId: true, vacancyId: true } }),
    ]);
    const groups = new Map<string, typeof board.vacancies>();
    for (const v of board.vacancies) groups.set(board.tradeKey(v.tradeSkill), [...(groups.get(board.tradeKey(v.tradeSkill)) ?? []), v]);
    const rows = [...groups].map(([tradeKey, vacancies]) => {
      const vacancyIds = new Set(vacancies.map((v) => v.id));
      const people = [...new Set(vacancies.flatMap((v) => (board.byVacancy.get(v.id) ?? []).map((p) => p.seeker.id)))];
      return {
        tradeKey,
        trade: workLabel(board.tradeName(vacancies[0].tradeSkill), vacancies.map((v) => v.tradeSkill)),
        businesses: distinct(vacancies.map((v) => v.businessId)),
        vacancies: vacancies.length,
        peopleNeeded: vacancies.reduce((n, v) => n + Math.max(1, v.headcount) - v.taken, 0),
        filled: vacancies.reduce((n, v) => n + v.taken, 0),
        peopleWhoFit: people.length,
        paid99: people.filter((id) => paid.has(id)).length,
        saidYes: distinct(yes.filter((i) => vacancyIds.has(i.vacancyId)).map((i) => i.jobSeekerId)),
        toCall: people.filter((id) => CALL_BACK_DUE_STATES.includes(states.get(id)!.state)).length,
        withHit: people.filter((id) => hits.has(id)).length,
      };
    });
    return { rows: rows.sort((a, b) => b.peopleNeeded - a.peopleNeeded || b.peopleWhoFit - a.peopleWhoFit || a.trade.localeCompare(b.trade)) };
  }

  async peopleOfWork(actor: JwtPayload, tradeKey: string) {
    const board = await this.boards.board(actor);
    const vacancies = board.vacancies.filter((v) => board.tradeKey(v.tradeSkill) === tradeKey);
    if (!vacancies.length) throw new NotFoundException('No open vacancy for that work');
    const ids = [...new Set(vacancies.flatMap((v) => (board.byVacancy.get(v.id) ?? []).map((p) => p.seeker.id)))];
    const signed = await this.signed(vacancies.map((v) => v.businessId));
    return {
      tradeKey,
      trade: workLabel(board.tradeName(vacancies[0].tradeSkill), vacancies.map((v) => v.tradeSkill)),
      vacancies: vacancies.map((v) => this.jobRow(board, v, signed)),
      people: await this.boards.people(board, ids, tradeKey, actor.role === 'ceo'),
    };
  }

  /** One open job as the desk lists it: what it is, what it pays, where, and how many of ours fit. */
  private jobRow(board: Board, v: Board['vacancies'][number], signed: ReadonlySet<string>) {
    const fits = board.byVacancy.get(v.id) ?? [];
    return {
      id: v.id,
      code: v.code,
      trade: v.tradeSkill,
      roleTitle: v.roleTitle,
      workingHours: v.workingHours,
      shiftStartTime: v.shiftStartTime,
      shiftEndTime: v.shiftEndTime,
      weeklyOff: v.weeklyOff, extras: v.extras,
      business: { id: v.business.id, code: v.business.code, name: v.business.name },
      area: v.locality ?? v.business.locality,
      openings: Math.max(1, v.headcount) - v.taken,
      salaryMinPaise: v.salaryMinPaise,
      salaryMaxPaise: v.salaryMaxPaise,
      salaryPeriod: v.salaryPeriod,
      signed: signed.has(v.businessId),
      paid499: Boolean(v.business.firstHirePaidAt),
      planKey: normaliseFirstHirePlan(v.business.firstHirePlan),
      confirmed: v.status === 'open',
      fit: fits.length,
      fullMatches: fits.filter((p) => p.fit.label === 'full').length,
    };
  }

  /**
   * Owner, 31 Dec 2026 ("on left business, on right the job seekers which are matching"): every open job and everyone who fits
   * at least one, in one answer, so the page can start from either side without opening another one.
   */
  async sideBySide(actor: JwtPayload) {
    const board = await this.boards.board(actor);
    const signed = await this.signed(board.vacancies.map((v) => v.businessId));
    return {
      jobs: board.vacancies.map((v) => ({ ...this.jobRow(board, v, signed), tradeKey: board.tradeKey(v.tradeSkill) })),
      people: await this.boards.people(board, [...board.fits.keys()], undefined, actor.role === 'ceo'),
    };
  }

  async byBusiness(actor: JwtPayload) {
    const board = await this.boards.board(actor);
    const ids = [...new Set(board.vacancies.map((v) => v.businessId))];
    const [signed, waiting] = await Promise.all([
      this.signed(ids),
      this.prisma.matchInterest.findMany({ where: { ...SEEKER_NOT_BANNED, businessId: { in: ids }, seekerSaidAt: { not: null }, businessSaidAt: null, status: { not: 'closed' } }, select: { businessId: true, jobSeekerId: true } }),
    ]);
    const rows = ids.map((id) => {
      const vacancies = board.vacancies.filter((v) => v.businessId === id);
      const b = vacancies[0].business;
      return {
        id,
        code: b.code,
        name: b.name,
        area: b.locality,
        vacancies: vacancies.map((v) => ({ id: v.id, trade: v.tradeSkill, tradeKey: board.tradeKey(v.tradeSkill), openings: Math.max(1, v.headcount) - v.taken })),
        peopleNeeded: vacancies.reduce((n, v) => n + Math.max(1, v.headcount) - v.taken, 0),
        waitingForOwner: distinct(waiting.filter((w) => w.businessId === id).map((w) => w.jobSeekerId)),
        signed: signed.has(id),
        paid499: Boolean(b.firstHirePaidAt),
        planKey: normaliseFirstHirePlan(b.firstHirePlan),
        notConfirmed: vacancies.filter((v) => v.status !== 'open').length,
      };
    });
    return { rows: rows.sort((a, b) => b.waitingForOwner - a.waitingForOwner || b.peopleNeeded - a.peopleNeeded || a.name.localeCompare(b.name)) };
  }

  async business(actor: JwtPayload, businessRef: string) {
    const board = await this.boards.board(actor);
    const vacancies = board.vacancies.filter((v) => v.business.id === businessRef || v.business.code === businessRef);
    if (!vacancies.length) throw new NotFoundException('No open vacancy at that business');
    const b = vacancies[0].business;
    const vacancyIds = vacancies.map((v) => v.id);
    const fitIds = [...new Set(vacancies.flatMap((v) => (board.byVacancy.get(v.id) ?? []).map((p) => p.seeker.id)))];
    const [signed, owner, interests, interviews, states] = await Promise.all([
      this.signed([b.id]),
      this.prisma.business.findUniqueOrThrow({ where: { id: b.id }, select: { ownerName: true, address: true, shopNumber: true, street: true, landmark: true, pincode: true, businessType: true, businessTypeOther: true } }),
      this.prisma.matchInterest.findMany({
        where: { vacancyId: { in: vacancyIds }, jobSeeker: (await deskScope(this.prisma, this.reporting, actor)).seeker },
        include: { jobSeeker: { select: { id: true, code: true, name: true, phone: true, locality: true, minSalary: true, maxSalary: true, salaryPeriod: true, travelDistanceKm: true, gender: true, trades: { select: { trade: true, yearsExperience: true } }, languages: { select: { language: true, speaks: true } } } } },
        orderBy: { seekerSaidAt: 'asc' },
      }),
      this.prisma.interview.findMany({
        where: { ...SEEKER_NOT_BANNED, vacancyId: { in: vacancyIds }, status: { notIn: ['cancelled', 'rescheduled'] } },
        select: { vacancyId: true, jobSeekerId: true, status: true, result: true, candidateArrivedAt: true, placement: { select: { paidAt: true, joinedDate: true } } },
      }),
      this.boards.callStates('job_seeker', fitIds, board.now),
    ]);
    const interestIds = interests.map((i) => i.jobSeekerId);
    const [paid, hits, lastCalls] = await Promise.all([this.boards.paid99(interestIds), this.boards.hits(interestIds), this.boards.callStates('job_seeker', interestIds, board.now)]);
    const person = (i: (typeof interests)[number]) => ({
      matchInterestId: i.id,
      jobSeeker: { id: i.jobSeeker.id, code: i.jobSeeker.code, name: i.jobSeeker.name, ...(actor.role === 'ceo' ? { phone: i.jobSeeker.phone } : {}), area: i.jobSeeker.locality, minSalaryPaise: i.jobSeeker.minSalary, maxSalaryPaise: i.jobSeeker.maxSalary, salaryPeriod: i.jobSeeker.salaryPeriod, paid99: paid.has(i.jobSeekerId), trades: i.jobSeeker.trades.map((t) => t.trade), travelKm: i.jobSeeker.travelDistanceKm, experienceYears: experienceYears(i.jobSeeker.trades), languages: i.jobSeeker.languages.filter((l) => l.speaks).map((l) => l.language), gender: i.jobSeeker.gender },
      hits: hits.get(i.jobSeekerId) ?? null,
      lastCallAt: lastCalls.get(i.jobSeekerId)?.lastAt ?? null,
      lastCallBy: lastCalls.get(i.jobSeekerId)?.by ?? null,
      saidYesAt: i.seekerSaidAt,
      ownerSaidYesAt: i.businessSaidAt,
      acceptsSalaryPaise: i.acceptsSalaryPaise,
      canStartOn: i.canStartOn,
      booked: interviews.some((x) => x.vacancyId === i.vacancyId && x.jobSeekerId === i.jobSeekerId && ['offered', 'confirmed'].includes(x.status)),
    });
    return {
      business: { id: b.id, code: b.code, name: b.name, area: b.locality, ownerName: owner.ownerName, address: owner.address || [owner.shopNumber, owner.street, owner.landmark, b.locality, owner.pincode].filter(Boolean).join(', ') || null, businessType: owner.businessType, businessTypeOther: owner.businessTypeOther, signed: signed.has(b.id), paid499: Boolean(b.firstHirePaidAt), planKey: normaliseFirstHirePlan(b.firstHirePlan) },
      vacancies: vacancies.map((v) => {
        const fits = (board.byVacancy.get(v.id) ?? []).map((p) => p.seeker.id);
        const pairs = interests.filter((i) => i.vacancyId === v.id && i.status !== 'closed');
        const held = interviews.filter((x) => x.vacancyId === v.id);
        const people = (rows: typeof held) => distinct(rows.map((x) => x.jobSeekerId));
        return {
          id: v.id,
          code: v.code,
          trade: v.tradeSkill,
          tradeKey: board.tradeKey(v.tradeSkill),
          roleTitle: v.roleTitle,
          workingHours: v.workingHours, shiftStartTime: v.shiftStartTime, shiftEndTime: v.shiftEndTime, weeklyOff: v.weeklyOff, extras: v.extras,
          openings: Math.max(1, v.headcount) - v.taken,
          salaryMinPaise: v.salaryMinPaise,
          salaryMaxPaise: v.salaryMaxPaise,
          salaryPeriod: v.salaryPeriod,
          confirmed: v.status === 'open',
          counts: {
            fit: fits.length,
            toCall: fits.filter((id) => CALL_BACK_DUE_STATES.includes(states.get(id)!.state)).length,
            saidYes: distinct(pairs.filter((i) => i.seekerSaidAt).map((i) => i.jobSeekerId)),
            ownerYes: distinct(pairs.filter((i) => i.businessSaidAt).map((i) => i.jobSeekerId)),
            booked: people(held.filter((x) => !['declined', 'no_reply'].includes(x.status))),
            went: people(held.filter((x) => x.status !== 'no_show' && (x.candidateArrivedAt || x.result))),
            result: people(held.filter((x) => x.result && x.status !== 'no_show')),
            paid: people(held.filter((x) => x.placement?.paidAt)),
            joined: people(held.filter((x) => x.placement?.joinedDate)),
          },
          waitingForOwner: pairs.filter((i) => i.seekerSaidAt && !i.businessSaidAt).map(person),
          // Distance and pay only warn here: the booking is allowed (owner, 28 Dec 2026).
          bothSaidYes: pairs.filter((i) => i.seekerSaidAt && i.businessSaidAt).map((i) => {
            const seeker = board.seekers.find((x) => x.id === i.jobSeekerId);
            const gap = seeker ? bothYesGap(seeker, v, board.policy) : null;
            return { ...person(i), gap };
          }),
        };
      }),
    };
  }

  async interviews(actor: JwtPayload, tab: string) {
    if (!(INTERVIEW_TABS as readonly string[]).includes(tab)) throw new BadRequestException(`tab must be one of: ${INTERVIEW_TABS.join(', ')}`);
    const scope = await deskScope(this.prisma, this.reporting, actor);
    const now = this.clock.now();
    if (tab === 'noshows') return { tab, rows: await this.noShows(scope, now) };
    const today = istDayStartUtc(now);
    const tomorrow = new Date(today.getTime() + DAY_MS);
    const live = ['offered', 'confirmed'];
    const where: Record<Exclude<InterviewTab, 'noshows'>, Prisma.InterviewWhereInput> = {
      today: { status: { in: live }, slotStartsAt: { gte: today, lt: tomorrow } },
      upcoming: { status: { in: live }, slotStartsAt: { gte: tomorrow } },
      waiting: { status: 'confirmed', result: null, slotEndsAt: { lt: now } },
      selected: { result: 'selected', OR: [{ placement: { is: null } }, { placement: { joinedDate: null, status: { notIn: ['cancelled', 'dropped_out', 'replaced', 'rejected'] } } }] },
    };
    let rows = await this.prisma.interview.findMany({
      where: { AND: [scope.interview, SEEKER_NOT_BANNED, where[tab as Exclude<InterviewTab, 'noshows'>]] },
      orderBy: { slotStartsAt: 'asc' },
      take: 200,
      include: {
        jobSeeker: { select: { id: true, code: true, name: true } },
        business: { select: { id: true, code: true, name: true } },
        vacancy: { select: { id: true, tradeSkill: true } },
        placement: { select: { id: true, paidAt: true, joinedDate: true, joiningDate: true } },
      },
    });
    if (tab === 'waiting' && rows.length) {
      // Already dealt with as a no-show: it is on the no-show tab.
      const hit = await this.prisma.jobSeekerHit.findMany({ where: { interviewId: { in: rows.map((r) => r.id) }, reason: 'interview_no_show', reversedAt: null }, select: { interviewId: true } });
      const done = new Set(hit.map((h) => h.interviewId));
      rows = rows.filter((r) => !done.has(r.id));
    }
    const ids = rows.map((r) => r.jobSeekerId);
    const [paid, hits] = await Promise.all([this.boards.paid99(ids), this.boards.hits(ids)]);
    return {
      tab,
      rows: rows.map((r) => ({
        id: r.id,
        code: r.code,
        jobSeeker: { ...r.jobSeeker, paid99: paid.has(r.jobSeekerId), hits: hits.get(r.jobSeekerId) ?? null },
        business: r.business,
        vacancy: { id: r.vacancy.id, trade: r.vacancy.tradeSkill },
        startsAt: r.slotStartsAt,
        status: r.status,
        interviewType: r.interviewType,
        confirmedVia: r.confirmedVia,
        unpaidBookingReason: r.unpaidBookingReason,
        reminderEveSentAt: r.reminderEveSentAt,
        reminder2hSentAt: r.reminder2hSentAt,
        arrivedAt: r.candidateArrivedAt,
        result: r.result,
        placement: r.placement,
        nextStep: tab === 'selected' ? (r.placement?.paidAt ? 'mark_joined' : 'ask_payment') : tab === 'waiting' ? (r.candidateArrivedAt ? 'call_owner_for_result' : 'reached_or_not') : tab === 'today' ? 'call_both' : 'change_time',
      })),
    };
  }

  /** The no-show tab: the hit, its notice and the 3-day routine (calls and WhatsApp), plus interviews recorded as no-show with no hit yet. */
  private async noShows(scope: DeskScope, now: Date) {
    const since = new Date(now.getTime() - NOSHOW_LIST_DAYS * DAY_MS);
    const hits = await this.prisma.jobSeekerHit.findMany({
      where: { reason: 'interview_no_show', reversedAt: null, supersededAt: null, recordedAt: { gte: since }, jobSeeker: scope.seeker },
      orderBy: { recordedAt: 'desc' },
      include: { jobSeeker: { select: { id: true, code: true, name: true } } },
    });
    const seekerIds = hits.map((h) => h.jobSeekerId);
    const [calls, messages, counts, interviews, unhit] = await Promise.all([
      this.prisma.callRecord.findMany({
        where: { subjectType: 'job_seeker', subjectId: { in: seekerIds }, direction: 'outbound', createdAt: { gte: since } },
        select: { subjectId: true, answered: true, createdAt: true },
      }),
      this.prisma.messageLog.findMany({ where: { relatedType: 'job_seeker_hit', relatedId: { in: hits.map((h) => h.id) }, status: { in: ['sent', 'delivered', 'read'] } }, select: { relatedId: true, createdAt: true } }),
      this.boards.hits(seekerIds),
      this.prisma.interview.findMany({ where: { id: { in: hits.flatMap((h) => h.interviewId ?? []) } }, select: { id: true, slotStartsAt: true, business: { select: { name: true } }, vacancy: { select: { tradeSkill: true } } } }),
      this.prisma.interview.findMany({
        where: { AND: [scope.interview, SEEKER_NOT_BANNED, { status: 'no_show', slotStartsAt: { gte: since } }] },
        select: { id: true, slotStartsAt: true, jobSeeker: { select: { id: true, code: true, name: true } }, business: { select: { name: true } }, vacancy: { select: { tradeSkill: true } } },
      }),
    ]);
    const anyHit = await this.prisma.jobSeekerHit.findMany({ where: { interviewId: { in: unhit.map((i) => i.id) } }, select: { interviewId: true } });
    const hitted = new Set(anyHit.map((h) => h.interviewId));
    return [
      ...unhit.filter((i) => !hitted.has(i.id)).map((i) => ({
        hitId: null, jobSeeker: i.jobSeeker, hits: null, interviewId: i.id, business: i.business.name, trade: i.vacancy.tradeSkill, interviewAt: i.slotStartsAt, noticeStatus: null, noticeAt: null, days: [], nextStep: 'add_hit' as const,
      })),
      ...hits.map((h) => {
        const first = istDayStartUtc(h.recordedAt).getTime();
        const days = Array.from({ length: NOSHOW_ROUTINE_DAYS }, (_, n) => {
          const from = first + n * DAY_MS;
          const on = (at: Date) => at.getTime() >= from && at.getTime() < from + DAY_MS;
          const mine = calls.filter((c) => c.subjectId === h.jobSeekerId && c.createdAt > h.recordedAt && on(c.createdAt));
          return { day: n + 1, date: new Date(from), tries: mine.length, answered: mine.some((c) => c.answered), messageSent: messages.some((m) => m.relatedId === h.id && on(m.createdAt)) };
        });
        const reached = days.some((d) => d.answered);
        const today = days.find((d) => d.date.getTime() === istDayStartUtc(now).getTime());
        const interview = interviews.find((i) => i.id === h.interviewId);
        return {
          hitId: h.id,
          jobSeeker: h.jobSeeker,
          hits: counts.get(h.jobSeekerId) ?? null,
          interviewId: h.interviewId,
          business: interview?.business.name ?? null,
          trade: interview?.vacancy.tradeSkill ?? null,
          interviewAt: interview?.slotStartsAt ?? null,
          noticeStatus: h.noticeStatus,
          noticeAt: h.noticeAt,
          days,
          nextStep: reached || !today ? ('done' as const) : today.tries < 2 ? ('call' as const) : today.messageSent ? ('done' as const) : ('send_whatsapp' as const),
        };
      }),
    ];
  }

  async closeToRefund(actor: JwtPayload) {
    return this.closeToRefundLists(await deskScope(this.prisma, this.reporting, actor));
  }

  /** Tab 3, fewest days first. Days and names only: no amount, ever. */
  private async closeToRefundLists(scope: DeskScope) {
    const now = this.clock.now();
    const policy = await this.pricing.current();
    const resolver = await loadTradeResolver(this.prisma);
    const left = (from: Date, days: number) => Math.ceil((from.getTime() + days * DAY_MS - now.getTime()) / DAY_MS);
    const [businesses, seekers, vacancies] = await Promise.all([
      this.prisma.business.findMany({
        where: {
          AND: [scope.business, { anonymisedAt: null, firstHirePaidAt: { gt: new Date(now.getTime() - policy.firstHireRefundDays * DAY_MS) } }],
          // Someone selected, or the money already going back: the clock is over.
          interviews: { none: { result: 'selected' } },
          payments: { none: { type: 'refund', refundKind: 'first_hire_unfilled' } },
        },
        select: { id: true, code: true, name: true, firstHirePaidAt: true, vacancies: { where: { status: { in: ['open', 'draft', 'awaiting_confirmation', 'pending_tl_check'] } }, select: { tradeSkill: true, headcount: true, status: true } } },
      }),
      this.prisma.jobSeeker.findMany({
        where: {
          AND: [scope.seeker, NOT_BANNED_SEEKER, { status: 'active', anonymisedAt: null, guaranteeStartsAt: { gt: new Date(now.getTime() - policy.jobSeekerGuaranteeDays * DAY_MS) } }],
          // An offer is a confirmed interview; a refund-ending hit ends the promise.
          interviews: { none: { status: { in: ['confirmed', 'completed'] } } },
          hits: { none: { reason: { in: [...REFUND_FORFEITING_HIT_REASONS] }, reversedAt: null, supersededAt: null } },
        },
        select: { id: true, code: true, name: true, locality: true, guaranteeStartsAt: true, trades: { select: { trade: true } } },
      }),
      this.prisma.vacancy.findMany({ where: { status: 'open', business: { anonymisedAt: null } }, select: { tradeSkill: true } }),
    ]);
    const open = new Set(vacancies.map((v) => resolver.key(v.tradeSkill)));
    return {
      businesses: businesses
        .map((b) => ({ id: b.id, code: b.code, name: b.name, paidAt: b.firstHirePaidAt!, daysLeft: left(b.firstHirePaidAt!, policy.firstHireRefundDays), openVacancies: b.vacancies.length, work: b.vacancies.map((v) => ({ trade: v.tradeSkill, headcount: v.headcount, confirmed: v.status === 'open' })) }))
        .sort((a, b) => a.daysLeft - b.daysLeft),
      jobSeekers: seekers
        .map((s) => ({ id: s.id, code: s.code, name: s.name, area: s.locality, trades: s.trades.map((t) => t.trade), daysLeft: left(s.guaranteeStartsAt!, policy.jobSeekerGuaranteeDays), hasVacancy: s.trades.some((t) => open.has(resolver.key(t.trade))) }))
        .sort((a, b) => a.daysLeft - b.daysLeft),
    };
  }

  private async signed(businessIds: string[]): Promise<Set<string>> {
    const rows = businessIds.length ? await this.prisma.businessAgreement.findMany({ where: { businessId: { in: businessIds } }, select: { businessId: true } }) : [];
    return new Set(rows.map((r) => r.businessId));
  }

  private async scopedSeekers(scope: DeskScope, ids: string[]): Promise<Set<string>> {
    const rows = await this.prisma.jobSeeker.findMany({ where: { AND: [scope.seeker, NOT_BANNED_SEEKER, { id: { in: [...new Set(ids)] } }] }, select: { id: true } });
    return new Set(rows.map((r) => r.id));
  }

  private async scopedBusinesses(scope: DeskScope, ids: string[]): Promise<Set<string>> {
    const rows = await this.prisma.business.findMany({ where: { AND: [scope.business, { id: { in: [...new Set(ids)] } }] }, select: { id: true } });
    return new Set(rows.map((r) => r.id));
  }
}

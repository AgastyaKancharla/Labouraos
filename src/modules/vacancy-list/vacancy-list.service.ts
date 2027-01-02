import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { queryText } from '../../common/http/plain-query';
import { PrismaService } from '../../common/prisma/prisma.service';
import { areaNameKey } from '../area/area.service';
import { parseAreas } from '../area/area-filter';
import { isBusinessSuspended } from '../business/business-candidate-access';
import { ConsentClock } from '../consent/consent-clock';
import { upfrontFirstHireDue } from '../first-hire/first-hire.rules';
import { RECEIVED_PAYMENT_STATUSES } from '../growth/growth.constants';
import { BusinessPaymentVacancy, BusinessPaymentView, loadBusinessPayments } from '../matches/matches-business-payment';
import { POOL_SEEKER_STATUSES, POOL_VACANCY_STATUSES } from '../matches/match-preview.rules';
import { seekersWithAreaCentrePin } from '../matches/pin-source';
import { PayGateService } from '../pay-gates/pay-gate.service';
import { PricingService } from '../pricing/pricing.service';
import { istDateValue } from '../telephony/call-agent-load';
import { loadTradeResolver, TradeResolver } from '../trade/related-trades';
import {
  loadPreferredAreaCentres, nearestTravelOrigin, preferredCentresOf, TravelOrigin, travelOrigins,
} from '../vacancy/travel-distance';
import { loadHiddenSeekerIds } from '../vacancy-marks/vacancy-marks.read';
import { VacancyMarksService } from '../vacancy-marks/vacancy-marks.service';
import { canBookOf, median, monthlyPaise, sortJobs, stepOf } from './vacancy-list.rules';
import {
  MoneyKind, VACANCY_STEPS, VacancyInterestResponse, VacancyListResponse, VacancyRow, VacancyStep, VacancySummary,
} from './vacancy-list.types';

/** A placement in these states does not take a place (the same list Matches uses). */
const NOT_TAKING_A_PLACE = ['cancelled', 'dropped_out', 'replaced', 'rejected'];
/** A first-hire refund in one of these states is over: the fee is no longer "going back". */
const REFUND_OVER = ['succeeded', 'completed', 'rejected', 'failed', 'cancelled'];
const DAY_MS = 86_400_000;

type Policy = Awaited<ReturnType<PricingService['current']>>;

interface Refund {
  businessId: string;
  businessCode: string;
  businessName: string;
  paidAt: Date;
  daysLeft: number;
  refundDate: string;
  refundRaised: boolean;
  amountPaise: number;
}

/** One job with everything worked out, before filters and distance. */
type Job = Omit<VacancyRow, 'distanceKm' | 'distanceApprox'> & { pin: { lat: number; lon: number; approx: boolean } | null };

interface Loaded {
  jobs: Job[];
  policy: Policy;
  resolver: TradeResolver;
  /** Our people by trade key. */
  byTrade: Map<string, Array<{ id: string; paid: boolean; askPaise: number | null }>>;
  refunds: Refund[];
  areaCentres: Map<string, { name: string; latitude: number; longitude: number }>;
}

@Injectable()
export class VacancyListService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly payGates: PayGateService,
    private readonly marks: VacancyMarksService,
    private readonly clock: ConsentClock,
  ) {}

  async summary(): Promise<VacancySummary> {
    const now = this.clock.now();
    const { jobs, resolver, byTrade, refunds, policy } = await this.load('ceo', now);
    const ours = new Map<string, boolean>();
    for (const job of jobs) for (const p of byTrade.get(resolver.key(job.trade)) ?? []) ours.set(p.id, p.paid);
    const wanted = jobs.reduce((sum, j) => sum + j.headcount, 0);
    const filled = jobs.reduce((sum, j) => sum + Math.min(j.filled, j.headcount), 0);
    const steps = VACANCY_STEPS.map((step: VacancyStep) => {
      const mine = jobs.filter((j) => j.step === step);
      return { step, count: mine.length, people: mine.reduce((s, j) => s + j.headcount - j.filled, 0), codes: mine.map((j) => j.code).sort() };
    });
    const soon = [...refunds].sort((a, b) => a.daysLeft - b.daysLeft || a.businessCode.localeCompare(b.businessCode));
    return {
      asOf: now.toISOString(),
      now: {
        jobs: jobs.length,
        businesses: new Set(jobs.map((j) => j.business.id)).size,
        peopleWanted: wanted,
        filled,
        stillToFill: wanted - filled,
        ourSeekers: ours.size,
        ourSeekersPaid: [...ours.values()].filter(Boolean).length,
      },
      toDo: { steps, sum: steps.reduce((s, x) => s + x.count, 0) },
      refundSoon: {
        refundDays: policy.firstHireRefundDays,
        items: soon.map(({ paidAt, ...r }) => ({
          ...r,
          paidAt: paidAt.toISOString(),
          vacancies: jobs.filter((j) => j.business.id === r.businessId).map((j) => ({ code: j.code, trade: j.trade, status: j.status })),
        })),
      },
    };
  }

  async list(actor: JwtPayload, query: Record<string, unknown>): Promise<VacancyListResponse> {
    const now = this.clock.now();
    const q = (name: string) => queryText(query[name], name)?.trim() || undefined;
    const statuses = parseList(q('status'), POOL_VACANCY_STATUSES, 'status');
    const stuck = parseList(q('stuck'), VACANCY_STEPS, 'stuck');
    const areas = new Set(parseAreas(query.areas).map(areaNameKey));
    const lat = parseNumber(q('lat'), 'lat', -90, 90);
    const lng = parseNumber(q('lng'), 'lng', -180, 180);
    if ((lat === null) !== (lng === null)) throw new BadRequestException('Send lat and lng together');
    let payAtLeast = parseNumber(q('payAtLeast'), 'payAtLeast', 0, 10_000_000);

    const { jobs, resolver, policy, areaCentres, byTrade } = await this.load(actor.role, now);

    // Where distances are measured from. What the agent picked wins over what the job seeker has saved.
    let near: string | null = q('near') ?? null;
    let origins: TravelOrigin[] = [];
    let originApprox = false;
    let forJobSeeker: VacancyListResponse['applied']['forJobSeeker'] = null;
    let seeker: Awaited<ReturnType<VacancyListService['savedDetails']>> | null = null;
    const ref = q('forJobSeeker');
    if (ref) {
      seeker = await this.savedDetails(ref);
      forJobSeeker = { id: seeker.id, code: seeker.code, name: seeker.name };
      if (payAtLeast === null && seeker.minSalary) {
        payAtLeast = Math.floor(monthlyPaise(seeker.minSalary, seeker.salaryPeriod, policy.salaryDaysPerMonth) / 100);
      }
    }
    if (lat !== null && lng !== null) {
      origins = [{ kind: 'home', area: null, latitude: lat, longitude: lng }];
    } else if (near) {
      const centre = areaCentres.get(areaNameKey(near));
      if (centre) {
        near = centre.name;
        originApprox = true;
        origins = [{ kind: 'home', area: null, latitude: centre.latitude, longitude: centre.longitude }];
      }
    } else if (seeker) {
      near = seeker.locality;
      origins = seeker.origins;
      originApprox = seeker.approx;
    }
    const measuring = origins.length > 0;

    const rows: VacancyRow[] = jobs.map(({ pin, ...job }) => {
      const best = pin && measuring ? nearestTravelOrigin(origins, pin.lat, pin.lon) : null;
      return {
        ...job,
        distanceKm: best ? Math.round(best.distanceKm * 10) / 10 : null,
        distanceApprox: best ? Boolean(pin?.approx) || originApprox || best.origin.kind === 'preferred' : false,
      };
    });

    const text = q('q')?.toLowerCase();
    const canBookOnly = q('canBookOnly') === 'true';
    const minPaise = payAtLeast === null || payAtLeast === 0 ? null : payAtLeast * 100;
    const exceptTrade = rows.filter((r) => {
      if (statuses.size && !statuses.has(r.status)) return false;
      if (stuck.size && !stuck.has(r.step)) return false;
      if (areas.size && !(r.area && areas.has(areaNameKey(r.area)))) return false;
      if (canBookOnly && r.canBook !== 'can_book_now') return false;
      if (minPaise !== null) {
        const pays = r.salaryMaxPaise ?? r.salaryMinPaise;
        if (pays === null || monthlyPaise(pays, r.salaryPeriod, policy.salaryDaysPerMonth) < minPaise) return false;
      }
      if (text && ![r.code, r.trade, r.business.name, r.business.code, r.area ?? ''].some((v) => v.toLowerCase().includes(text))) return false;
      return true;
    });
    const trades = new Set((q('trade') ?? '').split(',').map((t) => t.trim()).filter(Boolean).map((t) => resolver.key(t)));
    const items = sortJobs(exceptTrade.filter((r) => !trades.size || trades.has(resolver.key(r.trade))), measuring);

    return {
      items,
      count: items.length,
      total: rows.length,
      peopleWanted: items.reduce((s, r) => s + Math.max(0, r.headcount - r.filled), 0),
      facets: { trades: tradeFacets(exceptTrade, resolver, byTrade), areas: areaFacets(rows) },
      applied: { near, nearKnown: near === null || measuring, payAtLeast, forJobSeeker },
    };
  }

  /** "He wants this": the agent's `interested` result of the vacancy work card (vacancy marks). Never a hit, never money. */
  async interest(actor: JwtPayload, vacancyRef: string, body: { jobSeekerId?: unknown; callRecordId?: unknown }): Promise<VacancyInterestResponse> {
    const vacancy = await this.prisma.vacancy.findFirst({
      where: vacancyRef.startsWith('VC-') ? { code: vacancyRef } : { id: vacancyRef },
      select: { id: true, code: true, status: true },
    });
    if (!vacancy) throw new NotFoundException('Vacancy not found');
    if (!(POOL_VACANCY_STATUSES as readonly string[]).includes(vacancy.status)) throw new ConflictException('This job is closed');
    if (typeof body.jobSeekerId !== 'string' || !body.jobSeekerId.trim()) throw new BadRequestException('jobSeekerId is required');
    const ref = body.jobSeekerId.trim();
    const seeker = await this.prisma.jobSeeker.findFirst({ where: ref.startsWith('JS-') ? { code: ref } : { id: ref }, select: { id: true } });
    const before = seeker
      ? await this.prisma.vacancyMatchMark.findFirst({ where: { vacancyId: vacancy.id, jobSeekerId: seeker.id, kind: 'interested', liftedAt: null }, select: { id: true } })
      : null;
    const answer = await this.marks.record(actor, { result: 'interested', vacancyId: vacancy.id, jobSeekerId: ref, callRecordId: body.callRecordId });
    return { recorded: true, alreadyRecorded: before !== null, vacancyId: vacancy.id, vacancyCode: vacancy.code, jobSeekerId: seeker!.id, markId: answer.mark!.id };
  }

  /** The job seeker's saved home, preferred areas and least salary ("nothing is typed twice"). */
  private async savedDetails(ref: string) {
    const s = await this.prisma.jobSeeker.findFirst({
      where: { AND: [ref.startsWith('JS-') ? { code: ref } : { id: ref }, { anonymisedAt: null }, NOT_BANNED_SEEKER] },
      select: {
        id: true, code: true, name: true, locality: true, pincode: true, latitude: true, longitude: true,
        preferredLocalities: true, minSalary: true, salaryPeriod: true,
      },
    });
    if (!s) throw new NotFoundException('Job seeker not found');
    const centres = await loadPreferredAreaCentres(this.prisma, [{ preferredLocalities: [...s.preferredLocalities, ...(s.locality ? [s.locality] : [])] }]);
    let home = { latitude: s.latitude, longitude: s.longitude };
    let approx = false;
    if (home.latitude === null || home.longitude === null) {
      const centre = s.locality ? centres.get(areaNameKey(s.locality)) : undefined;
      if (centre) {
        home = { latitude: centre.latitude, longitude: centre.longitude };
        approx = true;
      }
    } else {
      const areaRows = await this.areaRows();
      approx = seekersWithAreaCentrePin([s], areaRows).has(s.id);
    }
    return { ...s, origins: travelOrigins(home, preferredCentresOf(s.preferredLocalities, centres)), approx };
  }

  private async areaRows() {
    const rows = await this.prisma.area.findMany({
      where: { active: true, mergedIntoId: null, latitude: { not: null }, longitude: { not: null } },
      select: { name: true, nameKey: true, pincode: true, latitude: true, longitude: true },
    });
    return rows.flatMap((a) => (a.latitude !== null && a.longitude !== null ? [{ ...a, latitude: a.latitude, longitude: a.longitude }] : []));
  }

  /** Every job that is not closed and still needs someone, city-wide (the CEO and call agents both see all of them). */
  private async load(role: string, now: Date): Promise<Loaded> {
    const [policy, resolver, vacancyRows, areaRows] = await Promise.all([
      this.pricing.current(),
      loadTradeResolver(this.prisma),
      this.prisma.vacancy.findMany({
        where: { status: { in: [...POOL_VACANCY_STATUSES] }, business: { anonymisedAt: null } },
        orderBy: [{ createdAt: 'asc' }, { code: 'asc' }],
        select: {
          id: true, code: true, status: true, tradeSkill: true, headcount: true, createdAt: true, locality: true, latitude: true, longitude: true,
          salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true,
          capturedBy: { select: { name: true } },
          business: {
            select: {
              id: true, code: true, name: true, locality: true, verificationStatus: true, pausedAt: true, suspendedAt: true, suspendedUntil: true,
              firstHireRequired: true, firstHirePaidAt: true, firstHirePlan: true,
            },
          },
        },
      }),
      this.areaRows(),
    ]);
    const areaCentres = new Map(areaRows.map((a) => [a.nameKey, a]));
    const businesses = [...new Map(vacancyRows.map((v) => [v.business.id, v.business])).values()];
    const vacancyIds = vacancyRows.map((v) => v.id);
    const [agreements, taken, payments, byTrade, refunds] = await Promise.all([
      this.prisma.businessAgreement.findMany({ where: { businessId: { in: businesses.map((b) => b.id) } }, select: { businessId: true } }),
      this.prisma.placement.groupBy({ by: ['vacancyId'], where: { vacancyId: { in: vacancyIds }, status: { notIn: NOT_TAKING_A_PLACE } }, _count: { _all: true } }),
      loadBusinessPayments(this.prisma, role, businesses, vacancyIds),
      this.ourPeople(resolver, policy, now),
      this.refunds(policy, now),
    ]);
    const signed = new Set(agreements.map((a) => a.businessId));
    const takenBy = new Map(taken.map((t) => [t.vacancyId, t._count._all]));
    const today = istDateValue(now).getTime();

    const jobs: Job[] = [];
    for (const v of vacancyRows) {
      const headcount = Math.max(1, v.headcount);
      const filled = takenBy.get(v.id) ?? 0;
      // A job with every place taken has nothing left to do (Matches hides it too).
      if (filled >= headcount) continue;
      const b = v.business;
      const people = byTrade.get(resolver.key(v.tradeSkill)) ?? [];
      const state = {
        status: v.status,
        signed: signed.has(b.id),
        stopped: Boolean(b.pausedAt) || isBusinessSuspended(b, now) || b.verificationStatus === 'rejected',
        feeDue: upfrontFirstHireDue(b),
      };
      const area = v.locality ?? b.locality ?? null;
      const centre = area ? areaCentres.get(areaNameKey(area)) : undefined;
      jobs.push({
        id: v.id,
        code: v.code,
        trade: v.tradeSkill,
        status: v.status,
        business: { id: b.id, code: b.code, name: b.name },
        area,
        salaryMinPaise: v.salaryMinPaise,
        salaryMaxPaise: v.salaryMaxPaise,
        salaryPeriod: v.salaryPeriod,
        headcount,
        filled,
        plan: b.firstHirePlan,
        signed: state.signed,
        canBook: canBookOf(state),
        step: stepOf({ ...state, ourPeople: people.length }),
        money: moneyOf(v, b.firstHirePlan, payments.get(b.id), refunds.find((r) => r.businessId === b.id), policy),
        ourPeople: people.length,
        ourPeoplePaid: people.filter((p) => p.paid).length,
        addedAt: v.createdAt.toISOString(),
        addedBy: v.capturedBy?.name ?? null,
        daysOpen: Math.max(0, Math.round((today - istDateValue(v.createdAt).getTime()) / DAY_MS)),
        pin:
          v.latitude !== null && v.longitude !== null
            ? { lat: v.latitude, lon: v.longitude, approx: false }
            : centre
              ? { lat: centre.latitude, lon: centre.longitude, approx: true }
              : null,
      });
    }
    return { jobs, policy, resolver, byTrade, refunds, areaCentres };
  }

  /** The same people Matches looks at: saved and not past, not "do not call" or a wrong number, not "not looking now". */
  private async ourPeople(resolver: TradeResolver, policy: Policy, now: Date): Promise<Loaded['byTrade']> {
    const where: Prisma.JobSeekerWhereInput[] = [{ status: { in: [...POOL_SEEKER_STATUSES] }, anonymisedAt: null }, NOT_BANNED_SEEKER];
    const [seekers, blocks, hidden] = await Promise.all([
      this.prisma.jobSeeker.findMany({
        where: { AND: where },
        select: { id: true, minSalary: true, salaryPeriod: true, trades: { select: { trade: true } } },
      }),
      this.prisma.contactBlock.findMany({
        where: { subjectType: 'job_seeker', kind: { in: ['do_not_call', 'wrong_number'] }, liftedAt: null },
        select: { subjectId: true },
      }),
      loadHiddenSeekerIds(this.prisma, now),
    ]);
    const out = new Set(blocks.map((b) => b.subjectId));
    const mine = seekers.filter((s) => !out.has(s.id) && !hidden.has(s.id));
    const paid = await this.payGates.states(mine.map((s) => s.id));
    const byTrade: Loaded['byTrade'] = new Map();
    for (const s of mine) {
      const person = {
        id: s.id,
        paid: (paid.get(s.id) ?? 'unpaid') !== 'unpaid',
        askPaise: s.minSalary ? monthlyPaise(s.minSalary, s.salaryPeriod, policy.salaryDaysPerMonth) : null,
      };
      for (const key of new Set(s.trades.map((t) => resolver.key(t.trade)))) byTrade.set(key, [...(byTrade.get(key) ?? []), person]);
    }
    return byTrade;
  }

  /**
   * First-hire fees that may go back, by the rule of the daily refund (`queueFirstHireRefunds`): paid through us, nobody
   * selected, not turned down the set number of suitable people, and no refund already over. One per business.
   */
  private async refunds(policy: Policy, now: Date): Promise<Refund[]> {
    const paid = await this.prisma.payment.findMany({
      where: {
        type: 'first_hire_fee', laterVacancy: false, status: { in: [...RECEIVED_PAYMENT_STATUSES] }, confirmedAt: { not: null }, business: { anonymisedAt: null },
        OR: [{ confirmedBy: null }, { confirmedBy: { not: 'recorded_outside' } }],
      },
      orderBy: { confirmedAt: 'asc' },
      select: { businessId: true, amount: true, confirmedAt: true, business: { select: { code: true, name: true } } },
    });
    const ids = [...new Set(paid.flatMap((p) => (p.businessId ? [p.businessId] : [])))];
    if (!ids.length) return [];
    const [selected, turnDowns, raised] = await Promise.all([
      this.prisma.placement.findMany({ where: { businessId: { in: ids }, status: { not: 'cancelled' } }, select: { businessId: true } }),
      this.prisma.interview.findMany({ where: { businessId: { in: ids }, result: 'not_selected' }, select: { businessId: true, resultRecordedAt: true } }),
      this.prisma.payment.findMany({
        where: { type: 'refund', subjectType: 'business', subjectId: { in: ids }, refundKind: 'first_hire_unfilled' },
        select: { subjectId: true, status: true },
      }),
    ]);
    const hired = new Set(selected.map((p) => p.businessId));
    const out: Refund[] = [];
    const seen = new Set<string>();
    for (const p of paid) {
      const businessId = p.businessId;
      if (!businessId || !p.confirmedAt || !p.business || seen.has(businessId)) continue;
      seen.add(businessId);
      if (hired.has(businessId)) continue;
      const since = p.confirmedAt;
      const turned = turnDowns.filter((t) => t.businessId === businessId && t.resultRecordedAt && t.resultRecordedAt >= since).length;
      if (turned >= policy.firstHireRefundTurnDowns) continue;
      const refunds = raised.filter((r) => r.subjectId === businessId);
      if (refunds.some((r) => REFUND_OVER.includes(r.status))) continue;
      const paidDay = istDateValue(since).getTime();
      const sinceDays = Math.round((istDateValue(now).getTime() - paidDay) / DAY_MS);
      out.push({
        businessId,
        businessCode: p.business.code,
        businessName: p.business.name,
        paidAt: since,
        daysLeft: Math.max(0, policy.firstHireRefundDays - sinceDays),
        refundDate: new Date(paidDay + policy.firstHireRefundDays * DAY_MS).toISOString().slice(0, 10),
        refundRaised: refunds.length > 0,
        amountPaise: p.amount,
      });
    }
    return out;
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayWords = (ymd: string) => `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]}`;

/**
 * The money words of one job. Which job a payment belongs to is decided only by `matches-business-payment.ts` (the oldest
 * open job is covered). The one amount in the words is the listed first-hire price; what was received is the CEO's field.
 */
function moneyOf(
  vacancy: { id: string; status: string; headcount: number },
  plan: string,
  view: BusinessPaymentView | undefined,
  refund: Refund | undefined,
  policy: Policy,
): VacancyRow['money'] {
  const fee = `₹${Math.round(policy.firstHireFeePaise / 100)}`;
  const mine: BusinessPaymentVacancy | undefined = view?.vacancies.find((v) => v.id === vacancy.id);
  const say = (kind: MoneyKind, words: string, refundDate: string | null = null) => ({
    kind, words, refundDate, ...(mine?.amountPaise !== undefined ? { amountPaise: mine.amountPaise } : {}),
  });
  if (mine && mine.paidPeople > 0) return say(mine.paidPeople >= mine.openings ? 'paid' : 'partly_paid', mine.words);
  if (mine?.paid) {
    if (mine.chosen > 0) return say('paid', mine.words);
    const covers = mine.openings > 1 ? `${fee} covers 1 of ${mine.openings}` : `Covered by the ${fee}`;
    return refund ? say('covered', `${covers} · back ${dayWords(refund.refundDate)} if nobody selected`, refund.refundDate) : say('covered', covers);
  }
  if (view?.paid) {
    const other = view.vacancies.find((v) => v.id !== vacancy.id && v.paid);
    if (other) return say('paid_on_other', `Paid on another job (${other.trade})`, refund?.refundDate ?? null);
    const waits = vacancy.status === 'open' ? '' : ' · waits for this job to be confirmed';
    return say('business_paid', `Business paid${waits}`, refund?.refundDate ?? null);
  }
  if (plan === 'full_at_selection') return say('at_selection', `${policy.placementFeePercent}% at selection · nothing now`);
  return say('not_paid', 'Not paid');
}

function tradeFacets(rows: VacancyRow[], resolver: TradeResolver, people: Loaded['byTrade']): VacancyListResponse['facets']['trades'] {
  const groups = new Map<string, VacancyRow[]>();
  for (const r of rows) groups.set(resolver.key(r.trade), [...(groups.get(resolver.key(r.trade)) ?? []), r]);
  return [...groups.entries()]
    .map(([key, jobs]) => ({
      trade: jobs[0].trade,
      jobs: jobs.length,
      people: jobs.reduce((s, j) => s + Math.max(0, j.headcount - j.filled), 0),
      ourPeople: people.get(key)?.length ?? 0,
      ourPeopleAskPaise: median((people.get(key) ?? []).flatMap((p) => (p.askPaise === null ? [] : [p.askPaise]))),
    }))
    .sort((a, b) => b.jobs - a.jobs || a.trade.localeCompare(b.trade));
}

function areaFacets(rows: VacancyRow[]): Array<{ name: string; count: number }> {
  const out = new Map<string, { name: string; count: number }>();
  for (const r of rows) {
    if (!r.area) continue;
    const key = areaNameKey(r.area);
    const entry = out.get(key) ?? { name: r.area, count: 0 };
    entry.count += 1;
    out.set(key, entry);
  }
  return [...out.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function parseList(raw: string | undefined, allowed: readonly string[], name: string): Set<string> {
  const values = (raw ?? '').split(',').map((v) => v.trim()).filter(Boolean);
  for (const v of values) if (!allowed.includes(v)) throw new BadRequestException(`${name} must be one of: ${allowed.join(', ')}`);
  return new Set(values);
}

function parseNumber(raw: string | undefined, name: string, min: number, max: number): number | null {
  if (raw === undefined) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) throw new BadRequestException(`${name} is not a valid number`);
  return n;
}

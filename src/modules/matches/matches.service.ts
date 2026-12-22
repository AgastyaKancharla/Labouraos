import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { OwnTeam, businessesOwnedBy, peopleOwnedBy } from '../../common/rbac/own-team';
import { seekerScope, vacancyScope } from '../ceo-portal/record-scope';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { PricingService } from '../pricing/pricing.service';
import { ConsentClock } from '../consent/consent-clock';
import { PASSED_ID_WHERE } from '../job-seeker/guarantee-start';
import { tradeKey } from '../vacancy/matching.service';
import { loadPreferredAreaCentres, preferredCentresOf } from '../vacancy/travel-distance';
import { vacancyShiftCategory } from '../business/business-shift';
import {
  bookable, Fit, PAST_SEEKER_STATUSES, POOL_SEEKER_STATUSES, POOL_VACANCY_STATUSES, PreviewSeeker, PreviewVacancy, previewFit,
  SEEKER_LABEL, SeekerReadiness, seekerReadiness, VACANCY_LABEL, VacancyReadiness, vacancyNotFieldChecked, vacancyReadiness,
} from './match-preview.rules';

/** Who may open the Matches tab (owner, 19 Dec 2026: "you take the decision"). Finance, HR and the Quality Auditor do not. */
export const MATCHES_ROLES = ['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'] as const;
const PAGE_SIZE = 50;

export interface MatchesQuery {
  trade?: string;
  area?: string;
  readiness?: string;
  hasMatches?: string;
  showPast?: string;
  mine?: string;
  page?: string;
  /** Today's matches: how many people to show per job (default 3, at most 20). */
  perJob?: string;
}

/** Today's matches: people shown under a job. "has_offer" and "past" people cannot be sent today, so they are left out. */
const TODAY_SEEKER_READINESS: readonly SeekerReadiness[] = ['ready', 'id_left', 'pay_and_id_left', 'consent_left'];
/** Paid people: the ₹499 is in (only the ID check may be left). Everyone else is "Not paid" (owner, 20 Dec 2026). */
const PAID_READINESS: readonly SeekerReadiness[] = ['ready', 'id_left'];
const PER_JOB_DEFAULT = 3;
const PER_JOB_MAX = 20;
const NONE_FIT_LIST = 20;

type Seeker = Omit<PreviewSeeker, 'trades'> & { code: string; name: string; maxSalary: number; createdAt: Date; idVerified: boolean; trades: Array<{ trade: string; isPrimary: boolean; yearsExperience: number }> };
type Vacancy = PreviewVacancy & {
  code: string;
  roleTitle: string | null;
  headcount: number;
  createdAt: Date;
  business: PreviewVacancy['business'] & { id: string; code: string; name: string; accountAgentId: string | null; leadCreatedByStaffId: string | null };
};

const readinessOf = (key: SeekerReadiness | VacancyReadiness, labels: Record<string, { label: string; next: string }>) => ({ key, ...labels[key] });
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * The Matches tab (owner, 19 Dec 2026). Read-only: it lists every saved job seeker and every saved vacancy in the
 * viewer's scope with who fits whom, each with a readiness label and the next step. Booking stays on the existing,
 * guarded routes; only a pair where both sides are "Ready" is marked bookable.
 *
 * Scope: call agents and field agents city-wide (they read all job seekers and vacancies, AGENTS.md §7); a Team Lead his
 * own team's records; a Manager his tree plus records with no owner; the CEO everything.
 *
 * Speed: one slim load of each side, then pairs are compared only inside the same trade (no seeker × vacancy loop).
 */
@Injectable()
export class MatchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: ReportingScopeService,
    private readonly pricing: PricingService,
    private readonly clock: ConsentClock,
  ) {}

  async vacancies(actor: JwtPayload, q: MatchesQuery) {
    const { seekers, vacancies, policy, now } = await this.load(actor, q);
    const bySeekerTrade = this.bucketSeekers(seekers);
    const rows = vacancies.map((v) => {
      const fits = this.fitsForVacancy(v, bySeekerTrade, policy, now);
      const vr = vacancyReadiness(v, now);
      return {
        ...this.vacancyCard(v, vr),
        fitCount: fits.length,
        readyCount: fits.filter((f) => f.readiness === 'ready').length,
        bookableCount: fits.filter((f) => bookable(f.readiness, vr)).length,
      };
    });
    const filtered = rows
      .filter((r) => !this.wantsReady(q) || r.readiness.key === 'ready')
      .filter((r) => q.hasMatches === 'false' || r.fitCount > 0)
      .sort((a, b) => b.bookableCount - a.bookableCount || b.fitCount - a.fitCount || b.createdAt.getTime() - a.createdAt.getTime());
    return this.paged(filtered, q);
  }

  /**
   * Owner, 20 Dec 2026 ("the vacancy should update with what we do"): how many job seekers fit each of these vacancies,
   * by the same rules as the Matches tab (paid or not, same trade, previewFit). Vacancies outside the viewer's Matches
   * scope, or a role without the Matches tab, get no count (absent from the map).
   */
  async fitCounts(actor: JwtPayload, vacancyIds: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (!vacancyIds.length || !(MATCHES_ROLES as readonly string[]).includes(actor.role)) return out;
    const { seekers, vacancies, policy, now } = await this.load(actor, {});
    const wanted = new Set(vacancyIds);
    const bySeekerTrade = this.bucketSeekers(seekers);
    for (const v of vacancies) if (wanted.has(v.id)) out.set(v.id, this.fitsForVacancy(v, bySeekerTrade, policy, now).length);
    return out;
  }

  async seekers(actor: JwtPayload, q: MatchesQuery) {
    const { seekers, vacancies, policy, now } = await this.load(actor, q);
    const byVacancyTrade = this.bucketVacancies(vacancies);
    const rows = seekers.map((s) => {
      const fits = this.fitsForSeeker(s, byVacancyTrade, policy, now);
      const sr = seekerReadiness(s);
      return {
        ...this.seekerCard(s, sr, now),
        fitCount: fits.length,
        readyCount: fits.filter((f) => f.readiness === 'ready').length,
        bookableCount: fits.filter((f) => bookable(sr, f.readiness)).length,
      };
    });
    const filtered = rows
      .filter((r) => !this.wantsReady(q) || r.readiness.key === 'ready')
      .filter((r) => q.hasMatches === 'false' || r.fitCount > 0)
      .sort((a, b) => b.bookableCount - a.bookableCount || b.fitCount - a.fitCount || b.createdAt.getTime() - a.createdAt.getTime());
    return this.paged(filtered, q);
  }

  /** The people who fit one vacancy (inside the viewer's scope). */
  async seekersForVacancy(actor: JwtPayload, vacancyId: string, q: MatchesQuery) {
    const { seekers, vacancies, policy, now } = await this.load(actor, { ...q, trade: undefined, area: undefined, mine: undefined });
    const v = vacancies.find((x) => x.id === vacancyId || x.code === vacancyId);
    if (!v) throw new NotFoundException('Vacancy not found');
    const vr = vacancyReadiness(v, now);
    const fits = this.fitsForVacancy(v, this.bucketSeekers(seekers), policy, now);
    const people = fits
      .map(({ seeker, fit, readiness }) => ({ ...this.seekerCard(seeker, readiness, now), fit, bookable: bookable(readiness, vr) }))
      .sort((a, b) => Number(b.bookable) - Number(a.bookable) || rank(a.readiness.key) - rank(b.readiness.key) || (a.fit.distanceKm ?? 999) - (b.fit.distanceKm ?? 999));
    return { vacancy: this.vacancyCard(v, vr), total: people.length, people };
  }

  /** The vacancies that fit one job seeker (inside the viewer's scope). Staff see the business name (owner, 19 Dec 2026). */
  async vacanciesForSeeker(actor: JwtPayload, seekerId: string, q: MatchesQuery) {
    const { seekers, vacancies, policy, now } = await this.load(actor, { ...q, trade: undefined, area: undefined, mine: undefined });
    const s = seekers.find((x) => x.id === seekerId || x.code === seekerId);
    if (!s) throw new NotFoundException('Job seeker not found');
    const sr = seekerReadiness(s);
    const fits = this.fitsForSeeker(s, this.bucketVacancies(vacancies), policy, now);
    const jobs = fits
      .map(({ vacancy, fit, readiness }) => ({ ...this.vacancyCard(vacancy, readiness), fit, bookable: bookable(sr, readiness) }))
      .sort((a, b) => Number(b.bookable) - Number(a.bookable) || (a.fit.distanceKm ?? 999) - (b.fit.distanceKm ?? 999));
    return { jobSeeker: this.seekerCard(s, sr, now), total: jobs.length, jobs };
  }

  /**
   * Today's matches (owner, 20 Dec 2026): every job that is Ready (open, owner confirmed, business allowed to see
   * candidates) with a place left, and the best people for it, so an agent knows who to call first. Owner: "show them
   * all, but it should show who paid and who is not so we can take the payment" - so people who fit but have not paid
   * are listed too, labelled Not paid, with their next step; only Ready + Ready is marked bookable (booking unchanged).
   * Order of people is the same as the vacancy's own list (bookable, then readiness, then a full salary match before an
   * "ask him" near miss, then nearest). Jobs with someone bookable come first, then the longest-open. Live: nothing is
   * stored, and a person drops out by himself once he has an offer. No phone, no fee, no score.
   */
  async today(actor: JwtPayload, q: MatchesQuery) {
    const perJob = q.perJob === undefined ? PER_JOB_DEFAULT : Number(q.perJob);
    if (!Number.isInteger(perJob) || perJob < 1 || perJob > PER_JOB_MAX) throw new BadRequestException(`perJob must be 1 to ${PER_JOB_MAX}`);
    const { seekers, vacancies, policy, now } = await this.load(actor, { ...q, showPast: undefined });
    const bySeekerTrade = this.bucketSeekers(seekers);
    const jobs: Array<ReturnType<MatchesService['vacancyCard']> & { people: TodayPerson[]; total: number; bookableCount: number; notPaidCount: number; moreCount: number }> = [];
    const noneFit: Array<{ id: string; code: string; trade: string; roleTitle: string | null; business: { id: string; code: string; name: string }; area: string | null }> = [];
    for (const v of vacancies) {
      const vr = vacancyReadiness(v, now);
      if (vr !== 'ready') continue;
      const people: TodayPerson[] = this.fitsForVacancy(v, bySeekerTrade, policy, now)
        .filter((f) => TODAY_SEEKER_READINESS.includes(f.readiness))
        .map(({ seeker, fit, readiness }) => ({
          ...this.seekerCard(seeker, readiness, now),
          fit,
          paid: PAID_READINESS.includes(readiness),
          bookable: bookable(readiness, vr),
        }))
        .sort((a, b) =>
          Number(b.bookable) - Number(a.bookable) ||
          rank(a.readiness.key) - rank(b.readiness.key) ||
          Number(a.fit.salaryNearMiss) - Number(b.fit.salaryNearMiss) ||
          (a.fit.distanceKm ?? 999) - (b.fit.distanceKm ?? 999));
      const card = this.vacancyCard(v, vr);
      if (people.length === 0) {
        noneFit.push({ id: card.id, code: card.code, trade: card.trade, roleTitle: card.roleTitle, business: card.business, area: card.area });
        continue;
      }
      jobs.push({
        ...card,
        people: people.slice(0, perJob),
        total: people.length,
        bookableCount: people.filter((p) => p.bookable).length,
        notPaidCount: people.filter((p) => !p.paid).length,
        moreCount: Math.max(0, people.length - perJob),
      });
    }
    jobs.sort((a, b) => Number(b.bookableCount > 0) - Number(a.bookableCount > 0) || a.createdAt.getTime() - b.createdAt.getTime());
    const listed = new Set(jobs.flatMap((j) => j.people.map((p) => p.id)));
    const everyone = new Map(jobs.flatMap((j) => j.people.map((p) => [p.id, p] as const)));
    const summary = {
      jobs: jobs.length,
      people: listed.size,
      paid: [...everyone.values()].filter((p) => p.paid).length,
      notPaid: [...everyone.values()].filter((p) => !p.paid).length,
      bookable: [...everyone.values()].filter((p) => p.bookable).length,
      jobsWithNobody: noneFit.length,
    };
    return {
      updatedAt: now,
      perJob,
      summary,
      ...this.paged(jobs, q),
      noneFit: noneFit.slice(0, NONE_FIT_LIST),
    };
  }

  // ----- loading -----

  private async load(actor: JwtPayload, q: MatchesQuery) {
    if (!(MATCHES_ROLES as readonly string[]).includes(actor.role)) throw new ForbiddenException('The Matches tab is for agents, Team Leads, Managers and the CEO');
    const now = this.clock.now();
    const policy = await this.pricing.current();
    const statuses: string[] = [...POOL_SEEKER_STATUSES, ...(q.showPast === 'true' ? PAST_SEEKER_STATUSES : [])];
    const seekerWhere: Prisma.JobSeekerWhereInput[] = [{ status: { in: statuses }, anonymisedAt: null }];
    const vacancyWhere: Prisma.VacancyWhereInput[] = [{ status: { in: [...POOL_VACANCY_STATUSES] }, business: { anonymisedAt: null } }];
    if (actor.role === 'team_lead') {
      const team = await new OwnTeam(this.prisma).memberIds(actor.sub);
      seekerWhere.push(peopleOwnedBy(team));
      vacancyWhere.push({ OR: [{ capturedByStaffId: { in: team } }, { business: businessesOwnedBy(team) }] });
    } else if (actor.role === 'manager') {
      const tree = { staffIds: [actor.sub, ...(await this.scope.peopleUnder(actor.sub))] };
      seekerWhere.push(seekerScope(tree));
      vacancyWhere.push(vacancyScope(tree));
    }
    if (q.mine === 'true' && actor.role === 'field_agent') {
      vacancyWhere.push({ OR: [{ business: { accountAgentId: actor.sub } }, { business: { accountAgentId: null, leadCreatedByStaffId: actor.sub } }] });
    }
    const trade = q.trade?.trim();
    if (trade) {
      if (trade.length > 80) throw new BadRequestException('trade is too long');
      seekerWhere.push({ trades: { some: { trade: { equals: trade, mode: 'insensitive' } } } });
      vacancyWhere.push({ tradeSkill: { equals: trade, mode: 'insensitive' } });
    }
    const area = q.area?.trim();
    if (area) {
      if (area.length > 80) throw new BadRequestException('area is too long');
      const pin = /^\d{6}$/.test(area);
      seekerWhere.push(pin ? { pincode: area } : { locality: { contains: area, mode: 'insensitive' } });
      vacancyWhere.push(pin
        ? { business: { pincode: area } }
        : { OR: [{ locality: { contains: area, mode: 'insensitive' } }, { business: { locality: { contains: area, mode: 'insensitive' } } }] });
    }

    const [seekerRows, vacancyRows] = await Promise.all([
      this.prisma.jobSeeker.findMany({
        where: { AND: seekerWhere },
        select: {
          id: true, code: true, name: true, status: true, minSalary: true, maxSalary: true, salaryPeriod: true, guaranteeFloorPaise: true,
          latitude: true, longitude: true, travelDistanceKm: true, preferredLocalities: true, pincode: true, locality: true, dateOfBirth: true, gender: true,
          shiftPreference: true, drivingLicenceType: true, certificates: true, createdAt: true,
          trades: { select: { trade: true, isPrimary: true, yearsExperience: true } },
          languages: { select: { language: true, speaks: true } },
          interviews: { where: { OR: [{ status: { in: ['offered', 'confirmed'] } }, { result: 'not_selected' }] }, select: { status: true, businessId: true, result: true } },
          placements: { where: { status: 'rejected' }, select: { businessId: true } },
          // Same ID rule as guarantee-start.ts: a passed ID check (Aadhaar QR, or another ID approved by a Team Lead or above).
          identityVerifications: { where: PASSED_ID_WHERE, take: 1, select: { id: true } },
        },
      }),
      this.prisma.vacancy.findMany({
        where: { AND: vacancyWhere },
        select: {
          id: true, code: true, status: true, businessId: true, tradeSkill: true, roleTitle: true, headcount: true, createdAt: true,
          salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true, latitude: true, longitude: true, locality: true,
          ageMin: true, ageMax: true, genderRequirement: true, languagesRequired: true, licencesRequired: true,
          shift: true, shiftStartTime: true, shiftEndTime: true,
          business: {
            select: {
              id: true, code: true, name: true, pincode: true, locality: true, accountAgentId: true, leadCreatedByStaffId: true,
              verificationStatus: true, inPersonOnboardedAt: true, fieldVerifiedAt: true, pausedAt: true, suspendedAt: true, suspendedUntil: true,
              firstHireRequired: true, firstHirePaidAt: true, firstHirePlan: true,
            },
          },
        },
      }),
    ]);
    // Never shown: people who asked not to be called.
    const blocked = new Set(
      seekerRows.length
        ? (await this.prisma.contactBlock.findMany({
            where: { subjectType: 'job_seeker', kind: 'do_not_call', liftedAt: null, subjectId: { in: seekerRows.map((s) => s.id) } },
            select: { subjectId: true },
          })).map((b) => b.subjectId)
        : [],
    );
    const areaCentres = await loadPreferredAreaCentres(this.prisma, seekerRows);
    const seekers: Seeker[] = seekerRows
      .filter((s) => !blocked.has(s.id))
      .map(({ interviews, placements, identityVerifications, preferredLocalities, ...s }) => ({
        ...s,
        preferredAreas: preferredCentresOf(preferredLocalities, areaCentres),
        idVerified: identityVerifications.length > 0,
        liveOffers: interviews.filter((i) => i.status === 'offered' || i.status === 'confirmed').length,
        rejectedByBusinessIds: [...interviews.filter((i) => i.result === 'not_selected').map((i) => i.businessId), ...placements.map((p) => p.businessId)],
      }));
    // Full vacancies (every opening taken) are not shown.
    const taken = vacancyRows.length
      ? await this.prisma.placement.groupBy({
          by: ['vacancyId'],
          where: { vacancyId: { in: vacancyRows.map((v) => v.id) }, status: { notIn: ['cancelled', 'dropped_out', 'replaced', 'rejected'] } },
          _count: { _all: true },
        })
      : [];
    const takenBy = new Map(taken.map((t) => [t.vacancyId, t._count._all]));
    const vacancies: Vacancy[] = vacancyRows.filter((v) => (takenBy.get(v.id) ?? 0) < Math.max(1, v.headcount));
    return { seekers, vacancies, policy: { salaryDaysPerMonth: policy.salaryDaysPerMonth, adultMinimumAge: policy.adultMinimumAge }, now };
  }

  // ----- matching inside a trade -----

  private bucketSeekers(seekers: Seeker[]) {
    const map = new Map<string, Seeker[]>();
    for (const s of seekers) for (const key of new Set(s.trades.map((t) => tradeKey(t.trade)))) map.set(key, [...(map.get(key) ?? []), s]);
    return map;
  }

  private bucketVacancies(vacancies: Vacancy[]) {
    const map = new Map<string, Vacancy[]>();
    for (const v of vacancies) map.set(tradeKey(v.tradeSkill), [...(map.get(tradeKey(v.tradeSkill)) ?? []), v]);
    return map;
  }

  private fitsForVacancy(v: Vacancy, bucket: Map<string, Seeker[]>, policy: { salaryDaysPerMonth: number; adultMinimumAge: number }, now: Date) {
    const out: Array<{ seeker: Seeker; fit: Fit; readiness: SeekerReadiness }> = [];
    for (const seeker of bucket.get(tradeKey(v.tradeSkill)) ?? []) {
      const fit = previewFit(seeker, v, policy, now);
      if (fit) out.push({ seeker, fit, readiness: seekerReadiness(seeker) });
    }
    return out;
  }

  private fitsForSeeker(s: Seeker, bucket: Map<string, Vacancy[]>, policy: { salaryDaysPerMonth: number; adultMinimumAge: number }, now: Date) {
    const out: Array<{ vacancy: Vacancy; fit: Fit; readiness: VacancyReadiness }> = [];
    const seen = new Set<string>();
    for (const key of new Set(s.trades.map((t) => tradeKey(t.trade)))) {
      for (const vacancy of bucket.get(key) ?? []) {
        if (seen.has(vacancy.id)) continue;
        seen.add(vacancy.id);
        const fit = previewFit(s, vacancy, policy, now);
        if (fit) out.push({ vacancy, fit, readiness: vacancyReadiness(vacancy, now) });
      }
    }
    return out;
  }

  // ----- what a row shows (no phone, no fee) -----

  private vacancyCard(v: Vacancy, readiness: VacancyReadiness) {
    return {
      id: v.id,
      code: v.code,
      trade: v.tradeSkill,
      roleTitle: v.roleTitle,
      business: { id: v.business.id, code: v.business.code, name: v.business.name },
      area: v.locality ?? v.business.locality,
      pincode: v.business.pincode,
      salaryMinPaise: v.salaryMinPaise,
      salaryMaxPaise: v.salaryMaxPaise,
      salaryPeriod: v.salaryPeriod,
      shift: vacancyShiftCategory(v),
      openings: Math.max(1, v.headcount),
      shiftStartTime: v.shiftStartTime ?? null,
      shiftEndTime: v.shiftEndTime ?? null,
      readiness: readinessOf(readiness, VACANCY_LABEL),
      /** Ready only because the shop paid: the field visit is not done (the booking box shows a warning). */
      notFieldChecked: readiness === 'ready' && vacancyNotFieldChecked(v, this.clock.now()),
      createdAt: v.createdAt,
    };
  }

  private seekerCard(s: Seeker, readiness: SeekerReadiness, now: Date) {
    const primary = s.trades.find((t) => t.isPrimary) ?? s.trades[0];
    return {
      id: s.id,
      code: s.code,
      firstName: firstName(s.name),
      age: s.dateOfBirth ? Math.floor((now.getTime() - s.dateOfBirth.getTime()) / (365.25 * 24 * 3600 * 1000)) : null,
      trade: primary?.trade ?? null,
      yearsExperience: primary?.yearsExperience ?? null,
      trades: s.trades.map((t) => t.trade),
      area: s.locality,
      pincode: s.pincode,
      minSalaryPaise: s.minSalary,
      maxSalaryPaise: s.maxSalary,
      salaryPeriod: s.salaryPeriod,
      /** The ₹499 is in (bank-confirmed): active or paid-waiting-for-ID, as in guarantee-start.ts. */
      paid: s.status === 'active' || s.status === 'paid_waiting_id',
      idVerified: s.idVerified,
      readiness: readinessOf(readiness, SEEKER_LABEL),
      createdAt: s.createdAt,
    };
  }

  private wantsReady(q: MatchesQuery) {
    return q.readiness === 'ready';
  }

  private paged<T>(rows: T[], q: MatchesQuery) {
    const page = q.page === undefined ? 1 : Number(q.page);
    if (!Number.isInteger(page) || page < 1) throw new BadRequestException('page must be a positive number');
    return { page, pageSize: PAGE_SIZE, total: rows.length, rows: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) };
  }
}

type TodayPerson = ReturnType<MatchesService['seekerCard']> & { fit: Fit; paid: boolean; bookable: boolean };

function rank(key: string): number {
  return ['ready', 'id_left', 'pay_and_id_left', 'consent_left', 'has_offer', 'past'].indexOf(key);
}

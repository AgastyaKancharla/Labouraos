import { chatPeopleFor, contactKey, loadLastContact } from '../../common/last-contact/last-contact';
import { SIGNED_AGREEMENT } from '../business/business-candidate-access';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { OwnTeam, businessesOwnedBy, peopleOwnedBy } from '../../common/rbac/own-team';
import { seekerScope, vacancyScope } from '../ceo-portal/record-scope';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { PricingService } from '../pricing/pricing.service';
import { ConsentClock } from '../consent/consent-clock';
import { PASSED_ID_WHERE } from '../job-seeker/guarantee-start';
import { loadTradeResolver, relatedSources, relatedTargets, TradeResolver } from '../trade/related-trades';
import { distanceWording, DistanceWording, loadPreferredAreaCentres, preferredCentresOf } from '../vacancy/travel-distance';
import { seekersWithAreaCentrePin } from './pin-source';
import { loadHiddenSeekerIds, loadLiveMarks, loadRemovedPeople, loadTries, pairKey } from '../vacancy-marks/vacancy-marks.read';
import { mayUndo, TriesSummary } from '../vacancy-marks/vacancy-marks.rules';
import { istDayStartUtc } from '../telephony/call-agent-load';
import { vacancyShiftCategory } from '../business/business-shift';
import {
  assessFit, bookable, Fit, GROUP_ORDER, MatchGroup, matchGroup, NO_FIT_LABEL, NoFitReason, PAST_SEEKER_STATUSES,
  POOL_SEEKER_STATUSES, POOL_VACANCY_STATUSES, PreviewSeeker, PreviewVacancy, previewFit, SEEKER_LABEL, SeekerReadiness, seekerReadiness, vacancyLabels, VacancyReadiness, vacancyNotFieldChecked, vacancyReadiness,
} from './match-preview.rules';
import { PayGateService } from '../pay-gates/pay-gate.service';
import { BusinessPaymentView, loadBusinessPayments } from './matches-business-payment';
import { SeekerPayState, payGateView } from '../../common/money/pay-gates';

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

/** payState is set only while the switch pay_before_interview is on (paid / unpaid words, never an amount). */
export type Seeker = Omit<PreviewSeeker, 'trades'> & { payState?: SeekerPayState; code: string; name: string; maxSalary: number; createdAt: Date; idVerified: boolean; trades: Array<{ trade: string; isPrimary: boolean; yearsExperience: number }> };
export type Vacancy = PreviewVacancy & {
  code: string;
  roleTitle: string | null;
  headcount: number;
  createdAt: Date;
  /** People who already take a place on it (a placement that is not cancelled, dropped out, replaced or rejected). */
  taken: number;
  weeklyOff: string | null;
  workingHours: string | null;
  experienceRequiredYears: number | null;
  interviewType: string | null;
  confirmedAt: Date | null;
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
 * Speed: one slim load of each side, then pairs are compared only inside the same or related trades (no seeker × vacancy
 * loop).
 */
@Injectable()
export class MatchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: ReportingScopeService,
    private readonly pricing: PricingService,
    private readonly clock: ConsentClock,
    // 22 Dec 2026: switch pay_before_interview. Absent in older specs: then nothing changes.
    @Optional() private readonly payGates?: PayGateService,
  ) {}

  /** The booking rule of the tab, plus (switch on) the pay rule: an unpaid job seeker is listed but never bookable. */
  private canBook(seeker: Seeker, base: boolean): boolean {
    return base && seeker.payState !== 'unpaid';
  }

  async vacancies(actor: JwtPayload, q: MatchesQuery) {
    const { seekers, vacancies, policy, now, resolver, skip } = await this.load(actor, q);
    const bySeekerTrade = this.bucketSeekers(seekers, resolver);
    const trade = q.trade?.trim();
    const rows = vacancies
      .filter((v) => !trade || resolver.key(v.tradeSkill) === resolver.key(trade))
      .map((v) => {
        const fits = this.fitsForVacancy(v, bySeekerTrade, policy, now, resolver, skip);
        const vr = vacancyReadiness(v, now);
        return {
          ...this.vacancyCard(v, vr),
          fitCount: fits.length,
          relatedCount: fits.filter((f) => f.fit.tier === 'related').length,
          readyCount: fits.filter((f) => matchGroup(f.readiness, f.fit) === 'ready').length,
          bookableCount: fits.filter((f) => this.canBook(f.seeker, bookable(f.readiness, vr, f.fit))).length,
          /** Nobody at all: why, as counts. */
          nobody: fits.length ? [] : this.whyNobody(v, bySeekerTrade, policy, now, resolver, skip),
        };
      });
    const filtered = rows
      .filter((r) => !this.wantsReady(q) || r.readiness.key === 'ready')
      .sort((a, b) => b.bookableCount - a.bookableCount || b.fitCount - b.relatedCount - (a.fitCount - a.relatedCount)
        || b.fitCount - a.fitCount || b.createdAt.getTime() - a.createdAt.getTime());
    const page = this.paged(filtered, q);
    return { ...page, rows: await this.withBusinessContact(actor, await this.withBusinessPayment(actor, page.rows, vacancies)) };
  }

  /**
   * Owner, 20 Dec 2026 ("the vacancy should update with what we do"): how many job seekers fit each of these vacancies,
   * by the same rules as the Matches tab (paid or not, same work, nothing to ask first). Vacancies outside the viewer's
   * Matches scope, or a role without the Matches tab, get no count (absent from the map).
   */
  async fitCounts(actor: JwtPayload, vacancyIds: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (!vacancyIds.length || !(MATCHES_ROLES as readonly string[]).includes(actor.role)) return out;
    const { seekers, vacancies, policy, now, resolver, skip } = await this.load(actor, {});
    const wanted = new Set(vacancyIds);
    const bySeekerTrade = this.bucketSeekers(seekers, resolver);
    for (const v of vacancies) {
      if (wanted.has(v.id)) out.set(v.id, this.fitsForVacancy(v, bySeekerTrade, policy, now, resolver, skip).filter((f) => clean(f.fit)).length);
    }
    return out;
  }

  async seekers(actor: JwtPayload, q: MatchesQuery) {
    const { seekers, vacancies, policy, now, resolver, skip } = await this.load(actor, q);
    const byVacancyTrade = this.bucketVacancies(vacancies, resolver);
    const trade = q.trade?.trim();
    const rows = seekers
      .filter((s) => !skip.hidden.has(s.id))
      .filter((s) => !trade || s.trades.some((t) => resolver.key(t.trade) === resolver.key(trade)))
      .map((s) => {
        const fits = this.fitsForSeeker(s, byVacancyTrade, policy, now, resolver, skip);
        const sr = seekerReadiness(s);
        return {
          ...this.seekerCard(s, sr, now),
          fitCount: fits.length,
          relatedCount: fits.filter((f) => f.fit.tier === 'related').length,
          readyCount: fits.filter((f) => f.readiness === 'ready' && clean(f.fit)).length,
          bookableCount: fits.filter((f) => this.canBook(s, bookable(sr, f.readiness, f.fit))).length,
        };
      });
    const filtered = rows
      .filter((r) => !this.wantsReady(q) || r.readiness.key === 'ready')
      .filter((r) => q.hasMatches === 'false' || r.fitCount > 0)
      .sort((a, b) => b.bookableCount - a.bookableCount || b.fitCount - a.fitCount || b.createdAt.getTime() - a.createdAt.getTime());
    return this.withContact(actor, this.paged(filtered, q));
  }

  /** Standard row (23 Dec 2026): `lastContact` on the job seekers of one answer (their rows, or a job's people); chats only where the viewer may read them. */
  private async withContact<A extends { rows?: Array<{ id: string }>; people?: Array<{ id: string }> }>(actor: JwtPayload, answer: A): Promise<A> {
    const lists = [answer.rows, answer.people].filter((l): l is Array<{ id: string }> => Array.isArray(l));
    const ids = [...new Set(lists.flatMap((l) => l.map((p) => p.id)))];
    const map = await loadLastContact(this.prisma, ids.map((id) => ({ type: 'job_seeker' as const, id })), { chatPeople: await chatPeopleFor(this.prisma, actor) });
    for (const l of lists) for (const p of l) Object.assign(p, { lastContact: map.get(contactKey('job_seeker', p.id)) ?? null });
    return answer;
  }

  /**
   * The people who fit one vacancy (inside the viewer's scope), in their groups: the data of the vacancy work card (owner,
   * 26 Dec 2026). Each person carries the distance in words, his tries, and his live results; people taken off this vacancy
   * come back under `removed` (with Undo for those who may), and a person hard to reach (3 tries on 3 days) sorts last.
   */
  async seekersForVacancy(actor: JwtPayload, vacancyId: string, q: MatchesQuery) {
    const { seekers, vacancies, policy, now, resolver, areaPinIds, skip } = await this.load(actor, { ...q, trade: undefined, area: undefined, mine: undefined });
    const v = vacancies.find((x) => x.id === vacancyId || x.code === vacancyId);
    if (!v) throw new NotFoundException('Vacancy not found');
    const vr = vacancyReadiness(v, now);
    const bySeekerTrade = this.bucketSeekers(seekers, resolver);
    const fits = this.fitsForVacancy(v, bySeekerTrade, policy, now, resolver, skip);
    const ids = fits.map((f) => f.seeker.id);
    const [tries, liveMarks] = await Promise.all([loadTries(this.prisma, [v.id], ids), loadLiveMarks(this.prisma, [v.id], ids)]);
    const people = fits
      .map(({ seeker, fit, readiness }) => this.workPerson(actor, v, seeker, fit, readiness, vr, now, areaPinIds, tries, liveMarks))
      .sort(byGroup);
    const answer = await this.withContact(actor, {
      vacancy: this.vacancyCard(v, vr),
      total: people.length,
      people,
      removed: await this.removedPeople(actor, v, seekers, policy, now, resolver, areaPinIds),
      nobody: people.length ? [] : this.whyNobody(v, bySeekerTrade, policy, now, resolver, skip),
    });
    const [withPay] = await this.withBusinessPayment(actor, [{ id: v.id, business: { id: v.business.id }, vacancy: answer.vacancy }], vacancies);
    const [withTalk] = await this.withBusinessContact(actor, [{ business: { id: v.business.id } }]);
    return { ...answer, vacancy: { ...answer.vacancy, businessPayment: withPay.businessPayment, lastContact: withTalk.lastContact } };
  }

  /** One person on a vacancy's list, with what the work card shows. */
  private workPerson(
    actor: JwtPayload, v: Vacancy, seeker: Seeker, fit: Fit, readiness: SeekerReadiness, vr: VacancyReadiness, now: Date,
    areaPinIds: ReadonlySet<string>, tries: Map<string, TriesSummary>, liveMarks: Awaited<ReturnType<typeof loadLiveMarks>>,
  ) {
    const t = tries.get(pairKey(v.id, seeker.id)) ?? null;
    return {
      ...this.seekerCard(seeker, readiness, now),
      fit,
      distance: this.distanceOf(fit, seeker.id, areaPinIds),
      group: (t?.hardToReach ? 'hard_to_reach' : matchGroup(readiness, fit)) as MatchGroup,
      paid: PAID_READINESS.includes(readiness),
      bookable: this.canBook(seeker, bookable(readiness, vr, fit)),
      tries: t ? { count: t.tries, days: t.days, lastAt: t.lastAt?.toISOString() ?? null, hardToReach: t.hardToReach } : null,
      marks: liveMarks
        .filter((m) => m.vacancyId === v.id && m.jobSeekerId === seeker.id)
        .map((m) => ({ id: m.id, kind: m.kind, untilDate: m.untilDate, callBackAt: m.callBackAt, at: m.createdAt, canUndo: mayUndo({ id: actor.sub, role: actor.role }, m, now) })),
    };
  }

  /** "Show removed (n)": the people taken off this vacancy, or "not looking now" from it, with who and why, and whether this viewer may undo. */
  private async removedPeople(actor: JwtPayload, v: Vacancy, seekers: Seeker[], policy: Policy, now: Date, resolver: TradeResolver, areaPinIds: ReadonlySet<string>) {
    const marks = await this.prisma.vacancyMatchMark.findMany({
      where: { vacancyId: v.id, liftedAt: null, OR: [{ kind: 'not_for_job' }, { kind: 'not_looking', untilDate: { gte: istDayStartUtc(now) } }] },
      orderBy: { createdAt: 'desc' },
      select: { id: true, jobSeekerId: true, kind: true, reason: true, note: true, untilDate: true, staffId: true, createdAt: true },
    });
    if (marks.length === 0) return [];
    const byId = new Map(seekers.map((s) => [s.id, s]));
    const staff = await this.prisma.staff.findMany({ where: { id: { in: [...new Set(marks.map((m) => m.staffId))] } }, select: { id: true, name: true } });
    const names = new Map(staff.map((x) => [x.id, firstName(x.name)]));
    return marks.flatMap((m) => {
      const seeker = byId.get(m.jobSeekerId);
      if (!seeker) return [];
      const fit = previewFit(seeker, v, policy, now, resolver);
      return [{
        ...this.seekerCard(seeker, seekerReadiness(seeker), now),
        distance: fit ? this.distanceOf(fit, seeker.id, areaPinIds) : distanceWording({ km: null }),
        mark: { id: m.id, kind: m.kind, reason: m.reason, note: m.note, untilDate: m.untilDate, at: m.createdAt, by: names.get(m.staffId) ?? null, canUndo: mayUndo({ id: actor.sub, role: actor.role }, m, now) },
      }];
    });
  }

  /** The vacancies that fit one job seeker (inside the viewer's scope). Staff see the business name (owner, 19 Dec 2026). */
  async vacanciesForSeeker(actor: JwtPayload, seekerId: string, q: MatchesQuery) {
    const { seekers, vacancies, policy, now, resolver, areaPinIds, skip } = await this.load(actor, { ...q, trade: undefined, area: undefined, mine: undefined });
    const s = seekers.find((x) => x.id === seekerId || x.code === seekerId);
    if (!s) throw new NotFoundException('Job seeker not found');
    const sr = seekerReadiness(s);
    const fits = this.fitsForSeeker(s, this.bucketVacancies(vacancies, resolver), policy, now, resolver, skip);
    const jobs = fits
      .map(({ vacancy, fit, readiness }) => ({ ...this.vacancyCard(vacancy, readiness), fit, distance: this.distanceOf(fit, s.id, areaPinIds), group: matchGroup(sr, fit), bookable: this.canBook(s, bookable(sr, readiness, fit)) }))
      .sort((a, b) => Number(b.bookable) - Number(a.bookable) || Number(!clean(a.fit)) - Number(!clean(b.fit))
        || Number(a.fit.rankLast) - Number(b.fit.rankLast) || (a.fit.distanceKm ?? 999) - (b.fit.distanceKm ?? 999));
    return { jobSeeker: this.seekerCard(s, sr, now), total: jobs.length, jobs };
  }

  /**
   * The CEO Command Center's "Matching" card (owner, 22 Dec 2026). Counts only; the salary gap is a job's pay, not
   * company money. People = those the Matches tab would list today (no one with a live offer or a closed record).
   */
  async overview(actor: JwtPayload) {
    if (actor.role !== 'ceo') throw new ForbiddenException('The matching overview is for the CEO');
    const { seekers, vacancies, policy, now, resolver, skip } = await this.load(actor, {});
    const bySeekerTrade = this.bucketSeekers(seekers, resolver);
    const buckets = () => ({ none: 0, oneOrTwo: 0, threeOrMore: 0 });
    const sameWork = buckets();
    const withRelated = buckets();
    const count = (into: ReturnType<typeof buckets>, n: number) => {
      into[n === 0 ? 'none' : n < 3 ? 'oneOrTwo' : 'threeOrMore'] += 1;
    };
    const stuck = { ownerNotConfirmed: { vacancies: 0, oldestDays: 0 }, businessCheckOrPayment: { vacancies: 0, oldestDays: 0 } };
    const recruit = new Map<string, { trade: string; openings: number; people: Set<string> }>();
    const raise = new Map<string, number>();
    const vacancyTrades = new Set<string>();
    for (const v of vacancies) {
      const vr = vacancyReadiness(v, now);
      const key = resolver.key(v.tradeSkill);
      vacancyTrades.add(key);
      const waiting = vr === 'owner_not_confirmed' || vr === 'team_lead_check' ? stuck.ownerNotConfirmed
        : vr === 'business_check_left' || vr === 'business_499_left' ? stuck.businessCheckOrPayment : null;
      if (waiting) {
        waiting.vacancies += 1;
        waiting.oldestDays = Math.max(waiting.oldestDays, Math.floor((now.getTime() - v.createdAt.getTime()) / 86_400_000));
      }
      if (v.status !== 'open') continue;
      const fits = this.fitsForVacancy(v, bySeekerTrade, policy, now, resolver, skip).filter((f) => TODAY_SEEKER_READINESS.includes(f.readiness));
      const same = fits.filter((f) => clean(f.fit));
      count(sameWork, same.length);
      count(withRelated, fits.length);
      const need = recruit.get(key) ?? { trade: resolver.resolve(v.tradeSkill), openings: 0, people: new Set<string>() };
      need.openings += Math.max(1, v.headcount);
      for (const f of same) need.people.add(f.seeker.id);
      recruit.set(key, need);
      // A person for whom the pay is the only thing in the way.
      const gaps = fits.filter((f) => f.fit.tier === 'same' && f.fit.ask.length === 1 && f.fit.salaryGapPaise !== null).map((f) => f.fit.salaryGapPaise!);
      if (gaps.length) raise.set(v.businessId, Math.min(raise.get(v.businessId) ?? Infinity, ...gaps));
    }
    const idle = new Map<string, { trade: string; people: number }>();
    for (const s of seekers) {
      if (!TODAY_SEEKER_READINESS.includes(seekerReadiness(s))) continue;
      for (const [key, name] of new Map(s.trades.map((t) => [resolver.key(t.trade), resolver.resolve(t.trade)]))) {
        if (vacancyTrades.has(key)) continue;
        const row = idle.get(key) ?? { trade: name, people: 0 };
        row.people += 1;
        idle.set(key, row);
      }
    }
    const gaps = [...raise.values()];
    return {
      openVacancies: sameWork.none + sameWork.oneOrTwo + sameWork.threeOrMore,
      sameWork,
      withRelated,
      stuck,
      peopleWithoutVacancy: [...idle.values()].sort((a, b) => b.people - a.people || a.trade.localeCompare(b.trade)).slice(0, 5),
      recruitFor: [...recruit.values()]
        .map((r) => ({ trade: r.trade, openings: r.openings, people: r.people.size }))
        .filter((r) => r.people < r.openings)
        .sort((a, b) => b.openings - b.people - (a.openings - a.people) || a.trade.localeCompare(b.trade))
        .slice(0, 5),
      askToRaise: { businesses: gaps.length, gapFromPaise: gaps.length ? Math.min(...gaps) : null, gapToPaise: gaps.length ? Math.max(...gaps) : null },
    };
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
    const { seekers, vacancies, policy, now, resolver, areaPinIds, skip } = await this.load(actor, { ...q, showPast: undefined });
    const bySeekerTrade = this.bucketSeekers(seekers, resolver);
    const trade = q.trade?.trim();
    // Owner, 26 Dec 2026: tries and live results for every job (sparse reads), so hard-to-reach people sink before the list is cut.
    const [triesAll, marksAll] = await Promise.all([loadTries(this.prisma, vacancies.map((x) => x.id)), loadLiveMarks(this.prisma, vacancies.map((x) => x.id))]);
    const jobs: Array<ReturnType<MatchesService['vacancyCard']> & { people: TodayPerson[]; total: number; bookableCount: number; notPaidCount: number; moreCount: number }> = [];
    const noneFit: Array<{ id: string; code: string; trade: string; roleTitle: string | null; business: { id: string; code: string; name: string }; area: string | null; why: string[] }> = [];
    for (const v of vacancies) {
      const vr = vacancyReadiness(v, now);
      if (vr !== 'ready' || (trade && resolver.key(v.tradeSkill) !== resolver.key(trade))) continue;
      const people: TodayPerson[] = this.fitsForVacancy(v, bySeekerTrade, policy, now, resolver, skip)
        .filter((f) => TODAY_SEEKER_READINESS.includes(f.readiness))
        .map(({ seeker, fit, readiness }) => this.workPerson(actor, v, seeker, fit, readiness, vr, now, areaPinIds, triesAll, marksAll))
        .sort(byGroup);
      const card = this.vacancyCard(v, vr);
      if (people.length === 0) {
        noneFit.push({ id: card.id, code: card.code, trade: card.trade, roleTitle: card.roleTitle, business: card.business, area: card.area, why: this.whyNobody(v, bySeekerTrade, policy, now, resolver, skip) });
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
    const pagedJobs = this.paged(jobs, q);
    await this.withContact(actor, { people: pagedJobs.rows.flatMap((j) => j.people) });
    const rows = await this.withBusinessContact(actor, await this.withBusinessPayment(actor, pagedJobs.rows, vacancies));
    return {
      updatedAt: now,
      perJob,
      summary,
      ...pagedJobs,
      rows,
      noneFit: noneFit.slice(0, NONE_FIT_LIST),
    };
  }

  /**
   * Business payment on top of each job (owner, 23 Dec 2026): paid or not, how many payments, and each of the business's
   * vacancies with its own state. ONE batch for the page, whatever the number of jobs (matches-business-payment.ts).
   */
  private async withBusinessPayment<R extends { id: string; business: { id: string } }>(actor: JwtPayload, rows: R[], vacancies: Vacancy[]): Promise<Array<R & { businessPayment: BusinessPaymentView | null }>> {
    const byBusiness = new Map(vacancies.map((v) => [v.business.id, { id: v.business.id, firstHirePaidAt: v.business.firstHirePaidAt ?? null, firstHirePlan: v.business.firstHirePlan ?? null }]));
    const wanted = [...new Set(rows.map((r) => r.business.id))].flatMap((id) => byBusiness.get(id) ?? []);
    const pay = await loadBusinessPayments(this.prisma, actor.role, wanted, rows.map((r) => r.id));
    return rows.map((r) => ({ ...r, businessPayment: pay.get(r.business.id) ?? null }));
  }

  /** The business's last call and last chat line on the vacancy work card's header (owner, 26 Dec 2026): words and times only. */
  private async withBusinessContact<R extends { business: { id: string } }>(actor: JwtPayload, rows: R[]) {
    const ids = [...new Set(rows.map((r) => r.business.id))];
    const map = await loadLastContact(this.prisma, ids.map((id) => ({ type: 'business' as const, id })), { chatPeople: await chatPeopleFor(this.prisma, actor) });
    return rows.map((r) => ({ ...r, lastContact: map.get(contactKey('business', r.business.id)) ?? null }));
  }

  // ----- loading -----

  /** The matchmaker desk (owner, 28 Dec 2026) reads the same pool, with the same scope and the same people left out, as this tab. */
  deskPool(actor: JwtPayload) {
    return this.load(actor, {});
  }

  private async load(actor: JwtPayload, q: MatchesQuery) {
    if (!(MATCHES_ROLES as readonly string[]).includes(actor.role)) throw new ForbiddenException('The Matches tab is for agents, Team Leads, Managers and the CEO');
    const now = this.clock.now();
    const policy = await this.pricing.current();
    const resolver = await loadTradeResolver(this.prisma);
    const statuses: string[] = [...POOL_SEEKER_STATUSES, ...(q.showPast === 'true' ? PAST_SEEKER_STATUSES : [])];
    // 23 Dec 2026: a banned person is in no Matches view (also if a status list is ever widened).
    const seekerWhere: Prisma.JobSeekerWhereInput[] = [{ status: { in: statuses }, anonymisedAt: null }, NOT_BANNED_SEEKER];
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
      // The trade asked for, its other names, and the related work on the other side (the rows are narrowed again).
      const names = (keys: string[]) => [...new Set(keys.flatMap((k) => resolver.namesFor(k)))];
      const wanted = resolver.resolve(trade);
      const theirs = names([trade, ...relatedSources(wanted)]);
      const jobs = names([trade, ...relatedTargets(wanted)]);
      seekerWhere.push({ OR: theirs.map((name) => ({ trades: { some: { trade: { equals: name, mode: 'insensitive' } } } })) });
      vacancyWhere.push({ OR: jobs.map((name) => ({ tradeSkill: { equals: name, mode: 'insensitive' } })) });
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
          latitude: true, longitude: true, travelDistanceKm: true, preferredLocalities: true, preferredAreaKm: true, anywhereInCity: true, city: true, pincode: true, locality: true, dateOfBirth: true, gender: true,
          shiftPreference: true, drivingLicenceType: true, certificates: true, createdAt: true, willingToRelocate: true, needsAccommodation: true,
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
          shift: true, shiftStartTime: true, shiftEndTime: true, extras: true,
          weeklyOff: true, workingHours: true, experienceRequiredYears: true, interviewType: true, confirmedAt: true, city: true,
          business: {
            select: {
              id: true, code: true, name: true, pincode: true, locality: true, accountAgentId: true, leadCreatedByStaffId: true,
              verificationStatus: true, inPersonOnboardedAt: true, fieldVerifiedAt: true, pausedAt: true, suspendedAt: true, suspendedUntil: true,
              firstHireRequired: true, firstHirePaidAt: true, firstHirePlan: true,
              autoCheckReasons: true, appCheckStatus: true, ...SIGNED_AGREEMENT,
            },
          },
        },
      }),
    ]);
    // Never shown: people who asked not to be called, and numbers marked wrong (owner, 26 Dec 2026: a wrong number leaves every list).
    const blocked = new Set(
      seekerRows.length
        ? (await this.prisma.contactBlock.findMany({
            where: { subjectType: 'job_seeker', kind: { in: ['do_not_call', 'wrong_number'] }, liftedAt: null, subjectId: { in: seekerRows.map((s) => s.id) } },
            select: { subjectId: true },
          })).map((b) => b.subjectId)
        : [],
    );
    const areaCentres = await loadPreferredAreaCentres(this.prisma, seekerRows);
    // Owner, 26 Dec 2026: which pins are only the centre of his area (pin-source.ts), so the distance is worded honestly.
    const areaRows = await this.prisma.area.findMany({
      where: { active: true, mergedIntoId: null, latitude: { not: null }, longitude: { not: null } },
      select: { nameKey: true, pincode: true, latitude: true, longitude: true },
    });
    const areaPinIds = seekersWithAreaCentrePin(
      seekerRows,
      areaRows.flatMap((a) => (a.latitude !== null && a.longitude !== null ? [{ nameKey: a.nameKey, pincode: a.pincode, latitude: a.latitude, longitude: a.longitude }] : [])),
    );
    const seekers: Seeker[] = seekerRows
      .filter((s) => !blocked.has(s.id))
      .map(({ interviews, placements, identityVerifications, preferredLocalities, preferredAreaKm, ...s }) => ({
        ...s,
        preferredAreas: preferredCentresOf(preferredLocalities, areaCentres, preferredAreaKm),
        idVerified: identityVerifications.length > 0,
        liveOffers: interviews.filter((i) => i.status === 'offered' || i.status === 'confirmed').length,
        rejectedByBusinessIds: [...interviews.filter((i) => i.result === 'not_selected').map((i) => i.businessId), ...placements.map((p) => p.businessId)],
      }));
    // Switch pay_before_interview on: who has paid at least the first Rs 99 (one read for the whole list).
    if (this.payGates && (await this.payGates.on())) {
      const states = await this.payGates.states(seekers.map((x) => x.id));
      for (const x of seekers) x.payState = states.get(x.id) ?? 'unpaid';
    }
    // Full vacancies (every opening taken) are not shown.
    const taken = vacancyRows.length
      ? await this.prisma.placement.groupBy({
          by: ['vacancyId'],
          where: { vacancyId: { in: vacancyRows.map((v) => v.id) }, status: { notIn: ['cancelled', 'dropped_out', 'replaced', 'rejected'] } },
          _count: { _all: true },
        })
      : [];
    const takenBy = new Map(taken.map((t) => [t.vacancyId, t._count._all]));
    const vacancies: Vacancy[] = vacancyRows
      .filter((v) => (takenBy.get(v.id) ?? 0) < Math.max(1, v.headcount))
      .map((v) => ({ ...v, taken: takenBy.get(v.id) ?? 0 }));
    // Owner, 26 Dec 2026: people taken off one vacancy ("not for this job") and people "not looking now" (every list, until a date).
    const skip: Skip = { removed: await loadRemovedPeople(this.prisma, {}), hidden: await loadHiddenSeekerIds(this.prisma, now) };
    return { seekers, vacancies, policy: { salaryDaysPerMonth: policy.salaryDaysPerMonth, adultMinimumAge: policy.adultMinimumAge }, now, resolver, areaPinIds, skip };
  }

  /** The distance in the agent's words: "6.2 km straight line", "about 6 km (his area to the shop)", or "Distance not known, ask his area". */
  private distanceOf(fit: Fit, seekerId: string, areaPinIds: ReadonlySet<string>): DistanceWording {
    return distanceWording({ km: fit.distanceKm, fromPreferredArea: fit.distanceFromArea ?? null, homePinIsAreaCentre: areaPinIds.has(seekerId) });
  }

  // ----- matching inside the same and related trades -----

  private bucketSeekers(seekers: Seeker[], resolver: TradeResolver) {
    const map = new Map<string, Seeker[]>();
    for (const s of seekers) for (const key of new Set(s.trades.map((t) => resolver.key(t.trade)))) map.set(key, [...(map.get(key) ?? []), s]);
    return map;
  }

  private bucketVacancies(vacancies: Vacancy[], resolver: TradeResolver) {
    const map = new Map<string, Vacancy[]>();
    for (const v of vacancies) map.set(resolver.key(v.tradeSkill), [...(map.get(resolver.key(v.tradeSkill)) ?? []), v]);
    return map;
  }

  /** Everyone whose work is the same as or related to the vacancy's, once each. */
  private candidates(v: Vacancy, bucket: Map<string, Seeker[]>, resolver: TradeResolver, skip: Skip): Set<Seeker> {
    const keys = [resolver.key(v.tradeSkill), ...relatedSources(resolver.resolve(v.tradeSkill))];
    return new Set(keys.flatMap((key) => bucket.get(key) ?? []).filter((seeker) => !skipped(skip, v.id, seeker.id)));
  }

  private fitsForVacancy(v: Vacancy, bucket: Map<string, Seeker[]>, policy: Policy, now: Date, resolver: TradeResolver, skip: Skip) {
    const out: Array<{ seeker: Seeker; fit: Fit; readiness: SeekerReadiness }> = [];
    for (const seeker of this.candidates(v, bucket, resolver, skip)) {
      const fit = previewFit(seeker, v, policy, now, resolver);
      if (fit) out.push({ seeker, fit, readiness: seekerReadiness(seeker) });
    }
    return out;
  }

  private fitsForSeeker(s: Seeker, bucket: Map<string, Vacancy[]>, policy: Policy, now: Date, resolver: TradeResolver, skip: Skip) {
    const keys = s.trades.flatMap((t) => [resolver.key(t.trade), ...relatedTargets(resolver.resolve(t.trade))]);
    const out: Array<{ vacancy: Vacancy; fit: Fit; readiness: VacancyReadiness }> = [];
    for (const vacancy of new Set([...new Set(keys)].flatMap((key) => bucket.get(key) ?? []))) {
      if (skipped(skip, vacancy.id, s.id)) continue;
      const fit = previewFit(s, vacancy, policy, now, resolver);
      if (fit) out.push({ vacancy, fit, readiness: vacancyReadiness(vacancy, now) });
    }
    return out;
  }

  /** "Nobody yet": why, as counts over the people with the same or related work. */
  private whyNobody(v: Vacancy, bucket: Map<string, Seeker[]>, policy: Policy, now: Date, resolver: TradeResolver, skip: Skip): string[] {
    const counts = new Map<string, number>();
    for (const seeker of this.candidates(v, bucket, resolver, skip)) {
      const result = assessFit(seeker, v, policy, now, resolver);
      if (!result) continue;
      const label = 'reason' in result ? NO_FIT_LABEL[result.reason as NoFitReason] : SEEKER_LABEL[seekerReadiness(seeker)].label;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    if (counts.size === 0) return ['No one is registered for this work or related work'];
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([label, n]) => `${label}: ${n}`);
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
      readiness: readinessOf(readiness, vacancyLabels()),
      /** Ready only because the shop paid: the field visit is not done (the booking box shows a warning). */
      notFieldChecked: readiness === 'ready' && vacancyNotFieldChecked(v, this.clock.now()),
      createdAt: v.createdAt,
      // The vacancy work card's header (owner, 26 Dec 2026): plain facts of the vacancy, no phone and no fee.
      status: v.status,
      wanted: Math.max(1, v.headcount),
      filled: v.taken,
      left: Math.max(0, Math.max(1, v.headcount) - v.taken),
      weeklyOff: v.weeklyOff,
      workingHours: v.workingHours,
      extras: v.extras ?? [],
      genderRequirement: v.genderRequirement,
      ageMin: v.ageMin,
      ageMax: v.ageMax,
      experienceRequiredYears: v.experienceRequiredYears,
      interviewType: v.interviewType,
      ownerConfirmed: v.confirmedAt !== null,
      fieldChecked: v.business.fieldVerifiedAt !== null && v.business.fieldVerifiedAt !== undefined,
      daysOpen: Math.max(0, Math.floor((this.clock.now().getTime() - v.createdAt.getTime()) / 86_400_000)),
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
      /** The work card's row (owner, 26 Dec 2026): languages he speaks, the shift he wants, interviews he already has. */
      languages: s.languages.filter((l) => l.speaks).map((l) => l.language),
      shiftPreference: s.shiftPreference,
      liveInterviews: s.liveOffers,
      /** The ₹499 is in (bank-confirmed): active or paid-waiting-for-ID, as in guarantee-start.ts. */
      paid: s.status === 'active' || s.status === 'paid_waiting_id',
      /** Switch pay_before_interview: the Unpaid chip and the reason on the disabled Book button (null while the switch is off). */
      payGate: s.payState ? payGateView(true, s.payState) : null,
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

type Policy = { salaryDaysPerMonth: number; adultMinimumAge: number };

/**
 * Who a list leaves out (owner, 26 Dec 2026): a person taken off ONE vacancy ("not for this job", `removed`) and a person
 * who is "not looking now" until a date (`hidden`, every vacancy list). Both come from VacancyMatchMark.
 */
export interface Skip {
  removed: ReadonlyMap<string, ReadonlySet<string>>;
  hidden: ReadonlySet<string>;
}
const skipped = (skip: Skip, vacancyId: string, seekerId: string) => skip.hidden.has(seekerId) || skip.removed.get(vacancyId)?.has(seekerId) === true;
type TodayPerson = ReturnType<MatchesService['seekerCard']> & { fit: Fit; distance: DistanceWording; group: MatchGroup; paid: boolean; bookable: boolean; tries: { count: number; days: number; lastAt: string | null; hardToReach: boolean } | null };

/** Same work with nothing to ask first. */
function clean(fit: Fit): boolean {
  return fit.tier === 'same' && fit.ask.length === 0;
}

/** Same work and paid, same work not paid, related (no recorded experience last), then the gaps. */
function byGroup(a: TodayPerson, b: TodayPerson): number {
  return GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) ||
    Number(b.bookable) - Number(a.bookable) ||
    Number(a.fit.rankLast) - Number(b.fit.rankLast) ||
    rank(a.readiness.key) - rank(b.readiness.key) ||
    Number(a.fit.salaryNearMiss) - Number(b.fit.salaryNearMiss) ||
    (a.fit.distanceKm ?? 999) - (b.fit.distanceKm ?? 999);
}

function rank(key: string): number {
  return ['ready', 'id_left', 'pay_and_id_left', 'consent_left', 'has_offer', 'past'].indexOf(key);
}

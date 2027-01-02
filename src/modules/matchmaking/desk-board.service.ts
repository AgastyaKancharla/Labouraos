import { Injectable } from '@nestjs/common';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MatchesService, Seeker, Vacancy } from '../matches/matches.service';
import { PayGateService } from '../pay-gates/pay-gate.service';
import { relatedTargets } from '../trade/related-trades';
import { istDayStartUtc } from '../telephony/call-agent-load';
import { FINAL_CALL_STATUSES } from '../call/call-status';
import { DeskFit, LABEL_ORDER, deskFit } from './desk-fit';
import { CallState, FitLabel } from './matchmaking.types';
import { hideBanned } from '../../common/banned/not-banned';

export interface BoardFit extends DeskFit {
  vacancy: Vacancy;
  tradeKey: string;
}
export interface Board {
  now: Date;
  policy: { salaryDaysPerMonth: number; adultMinimumAge: number };
  vacancies: Vacancy[];
  seekers: Seeker[];
  /** Every open vacancy each person fits, across all his trades. People with none are absent. */
  fits: Map<string, BoardFit[]>;
  byVacancy: Map<string, Array<{ seeker: Seeker; fit: BoardFit }>>;
  tradeKey: (name: string) => string;
  tradeName: (name: string) => string;
}

/** A call placed from the desk, or about a vacancy offer. */
export const JOB_CALL_WHERE = { OR: [{ purpose: { in: ['match_call', 'offer'] } }, { relatedType: { in: ['vacancy', 'vacancy-match'] } }] };
export const CALL_BACK_DUE_STATES: readonly CallState[] = ['never_called', 'call_back_due'];

/** The data behind the desk: the Matches pool (same scope), the desk's fit labels and the facts shown about each person. */
@Injectable()
export class DeskBoardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly matches: MatchesService,
    private readonly payGates: PayGateService,
  ) {}

  async board(actor: JwtPayload): Promise<Board> {
    const { seekers, vacancies, policy, now, resolver, skip } = await this.matches.deskPool(actor);
    const byTrade = new Map<string, Vacancy[]>();
    for (const v of vacancies) byTrade.set(resolver.key(v.tradeSkill), [...(byTrade.get(resolver.key(v.tradeSkill)) ?? []), v]);
    const fits: Board['fits'] = new Map();
    const byVacancy: Board['byVacancy'] = new Map();
    for (const seeker of seekers) {
      if (skip.hidden.has(seeker.id)) continue;
      const keys = new Set(seeker.trades.flatMap((t) => [resolver.key(t.trade), ...relatedTargets(resolver.resolve(t.trade))]));
      const mine: BoardFit[] = [];
      for (const vacancy of new Set([...keys].flatMap((k) => byTrade.get(k) ?? []))) {
        if (skip.removed.get(vacancy.id)?.has(seeker.id)) continue;
        const fit = deskFit(seeker, vacancy, policy, now, resolver);
        if (!fit) continue;
        const row = { ...fit, vacancy, tradeKey: resolver.key(vacancy.tradeSkill) };
        mine.push(row);
        byVacancy.set(vacancy.id, [...(byVacancy.get(vacancy.id) ?? []), { seeker, fit: row }]);
      }
      if (mine.length) fits.set(seeker.id, mine.sort(byBest));
    }
    return { now, policy, vacancies, seekers, fits, byVacancy, tradeKey: (n) => resolver.key(n), tradeName: (n) => resolver.resolve(n) };
  }

  /** Call state of each person: a call-back due first, else how many tries, else when we last spoke. One batch. */
  async callStates(subjectType: 'job_seeker' | 'business', ids: string[], now: Date) {
    const out = new Map<string, { state: CallState; tries: number; lastAt: Date | null; by: string | null; calledToday: boolean; callBackAt: Date | null }>();
    if (!ids.length) return out;
    const [calls, tasks] = await Promise.all([
      this.prisma.callRecord.findMany({
        where: { subjectType, subjectId: { in: ids }, direction: 'outbound', ...JOB_CALL_WHERE },
        orderBy: { createdAt: 'asc' },
        select: { subjectId: true, answered: true, providerStatus: true, createdAt: true, staff: { select: { name: true } } },
      }),
      this.prisma.callTask.findMany({ where: { subjectType, subjectId: { in: ids }, kind: 'callback', status: 'open' }, select: { subjectId: true, dueAt: true } }),
    ]);
    const today = istDayStartUtc(now).getTime();
    const endOfToday = today + 86_400_000;
    for (const id of ids) {
      const mine = calls.filter((c) => c.subjectId === id);
      const last = mine[mine.length - 1];
      let tries = 0;
      for (const c of mine) {
        if (c.answered) tries = 0;
        else if ((FINAL_CALL_STATUSES as readonly string[]).includes(c.providerStatus)) tries += 1;
      }
      const due = tasks.filter((t) => t.subjectId === id && t.dueAt.getTime() < endOfToday).map((t) => t.dueAt).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
      const state: CallState = due ? 'call_back_due' : tries > 0 ? 'tried' : mine.some((c) => c.answered) ? 'called' : 'never_called';
      out.set(id, {
        state, tries,
        lastAt: last?.createdAt ?? null,
        by: last?.staff?.name ?? null,
        calledToday: Boolean(last && last.createdAt.getTime() >= today),
        callBackAt: due,
      });
    }
    return out;
  }

  /** Live hits of each person, the latest first: the red mark. A person with hits stays in every list (owner, 28 Dec 2026). */
  async hits(jobSeekerIds: string[]) {
    const rows = jobSeekerIds.length
      ? await this.prisma.jobSeekerHit.findMany({
          where: { jobSeekerId: { in: jobSeekerIds }, reversedAt: null, supersededAt: null },
          orderBy: { recordedAt: 'desc' },
          select: { jobSeekerId: true, reason: true, recordedAt: true, interviewId: true, noticeStatus: true },
        })
      : [];
    const interviewIds = rows.flatMap((r) => (r.interviewId ? [r.interviewId] : []));
    const interviews = interviewIds.length
      ? await this.prisma.interview.findMany({ where: { id: { in: interviewIds } }, select: { id: true, business: { select: { name: true } } } })
      : [];
    const businessOf = new Map(interviews.map((i) => [i.id, i.business.name]));
    const out = new Map<string, { count: number; of: number; latest: { reason: string; at: Date; business: string | null; noticeStatus: string | null } }>();
    for (const r of rows) {
      const have = out.get(r.jobSeekerId);
      if (have) have.count += 1;
      else out.set(r.jobSeekerId, { count: 1, of: 3, latest: { reason: r.reason, at: r.recordedAt, business: r.interviewId ? businessOf.get(r.interviewId) ?? null : null, noticeStatus: r.noticeStatus } });
    }
    return out;
  }

  /** Who paid at least the ₹99 (whatever the pay switch says: the desk always shows it). */
  async paid99(jobSeekerIds: string[]): Promise<Set<string>> {
    const states = await this.payGates.states(jobSeekerIds);
    return new Set([...states].filter(([, s]) => s !== 'unpaid').map(([id]) => id));
  }

  /** The people rows of the desk: each person once, every fit, sorted best match first. */
  async people(board: Board, seekerIds: string[], sortTradeKey?: string, withPhone = false) {
    const seekers = board.seekers.filter((s) => seekerIds.includes(s.id));
    const ids = seekers.map((s) => s.id);
    const [states, hits, paid, staffRows, interviews, interests, consents] = await Promise.all([
      this.callStates('job_seeker', ids, board.now),
      this.hits(ids),
      this.paid99(ids),
      this.prisma.jobSeeker.findMany({ where: hideBanned({ id: { in: ids } }), select: { id: true, registeredByStaffId: true, phone: withPhone } }),
      this.prisma.interview.findMany({
        where: { jobSeekerId: { in: ids }, status: { in: ['offered', 'confirmed'] }, slotEndsAt: { gte: board.now } },
        orderBy: { slotStartsAt: 'asc' },
        select: { id: true, jobSeekerId: true, vacancyId: true, status: true, slotStartsAt: true, business: { select: { name: true } } },
      }),
      this.prisma.matchInterest.findMany({
        where: { jobSeekerId: { in: ids }, OR: [{ seekerAnswer: { not: null } }, { seekerSaidAt: { not: null } }, { businessSaidAt: { not: null } }] },
        select: { id: true, jobSeekerId: true, vacancyId: true, seekerAnswer: true, seekerSaidAt: true, seekerSaidBy: true, businessSaidAt: true, businessAnswer: true, closedReason: true, status: true, updatedAt: true },
      }),
      this.prisma.consent.findMany({
        where: { subjectType: 'job_seeker', subjectId: { in: ids }, purpose: { in: ['call_recording', 'job_matching'] } },
        select: { subjectId: true, purpose: true, granted: true, grantedAt: true, withdrawnAt: true },
      }),
    ]);
    const staffIds = [...new Set([...staffRows.flatMap((r) => r.registeredByStaffId ?? []), ...interests.flatMap((i) => i.seekerSaidBy ?? [])])];
    const names = new Map((await this.prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
    const registeredBy = new Map(staffRows.map((r) => [r.id, r.registeredByStaffId ? names.get(r.registeredByStaffId) ?? null : null]));
    const phones = new Map(staffRows.map((r) => [r.id, (r as { phone?: string }).phone ?? null]));
    const rows = seekers.map((s) => {
      const fits = board.fits.get(s.id) ?? [];
      const scoped = sortTradeKey ? fits.filter((f) => f.tradeKey === sortTradeKey) : fits;
      const best = [...scoped].sort(byBest)[0] ?? null;
      const call = states.get(s.id)!;
      return {
        id: s.id,
        code: s.code,
        name: s.name,
        // Owner, 29 Dec 2026: only the CEO's desk carries the mobile number (every other role calls with the button).
        ...(withPhone ? { phone: phones.get(s.id) ?? null } : {}),
        area: s.locality,
        trades: s.trades.map((t) => t.trade),
        experienceYears: experienceYears(s.trades),
        languages: s.languages.filter((l) => l.speaks).map((l) => l.language),
        gender: s.gender,
        travelKm: s.travelDistanceKm,
        minSalaryPaise: s.minSalary,
        maxSalaryPaise: s.maxSalary,
        salaryPeriod: s.salaryPeriod,
        registeredBy: registeredBy.get(s.id) ?? null,
        registeredAt: s.createdAt,
        status: s.status,
        paid99: paid.has(s.id),
        consent: consentState(consents.filter((c) => c.subjectId === s.id)),
        hits: hits.get(s.id) ?? null,
        call,
        interview: interviews.filter((i) => i.jobSeekerId === s.id).map((i) => ({ id: i.id, vacancyId: i.vacancyId, status: i.status, startsAt: i.slotStartsAt, business: i.business.name }))[0] ?? null,
        best: (best?.label ?? null) as FitLabel | null,
        bestKm: best?.distanceKm ?? null,
        fits: fits.map(fitView),
        answers: interests.filter((i) => i.jobSeekerId === s.id).map((i) => ({
          matchInterestId: i.id,
          vacancyId: i.vacancyId,
          answer: i.seekerAnswer ?? (i.seekerSaidAt ? 'yes' : null),
          at: i.seekerSaidAt ?? i.updatedAt,
          by: i.seekerSaidBy ? (i.seekerSaidBy === 'app' ? 'app' : names.get(i.seekerSaidBy) ?? null) : null,
          ownerSaidYes: i.businessSaidAt !== null,
          ownerAnswer: i.businessAnswer,
          closedReason: i.closedReason,
        })),
      };
    });
    return rows.sort((a, b) =>
      Number(b.call.state === 'call_back_due') - Number(a.call.state === 'call_back_due') ||
      rank(a.best) - rank(b.best) ||
      (a.bestKm ?? 9999) - (b.bestKm ?? 9999) ||
      a.name.localeCompare(b.name));
  }
}

/** The most years recorded in any of their kinds of work; null = not recorded. */
export function experienceYears(trades: ReadonlyArray<{ yearsExperience?: number | null }>): number | null {
  const years = trades.flatMap((t) => (typeof t.yearsExperience === 'number' ? [t.yearsExperience] : []));
  return years.length ? Math.max(...years) : null;
}

/**
 * What a call to this person can be, by the rule in CallService.place: 'done' = a job call; 'not_done' = a general call,
 * which becomes the call that explains consent; 'withdrawn' = the recording question was answered and it is not given.
 */
export function consentState(rows: Array<{ purpose: string; granted: boolean; grantedAt: Date | null; withdrawnAt: Date | null }>): 'done' | 'not_done' | 'withdrawn' {
  const given = (purpose: string) => rows.some((r) => r.purpose === purpose && r.granted && r.grantedAt && !r.withdrawnAt);
  if (given('call_recording')) return given('job_matching') ? 'done' : 'not_done';
  return rows.some((r) => r.purpose === 'call_recording') ? 'withdrawn' : 'not_done';
}

const rank = (label: FitLabel | null) => (label ? LABEL_ORDER.indexOf(label) : LABEL_ORDER.length);

export function byBest(a: DeskFit, b: DeskFit): number {
  return rank(a.label) - rank(b.label) || (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999);
}

export function fitView(f: BoardFit) {
  return {
    vacancyId: f.vacancy.id,
    vacancyCode: f.vacancy.code,
    tradeKey: f.tradeKey,
    trade: f.vacancy.tradeSkill,
    roleTitle: f.vacancy.roleTitle,
    business: { id: f.vacancy.business.id, code: f.vacancy.business.code, name: f.vacancy.business.name },
    area: f.vacancy.locality ?? f.vacancy.business.locality,
    salaryMinPaise: f.vacancy.salaryMinPaise,
    salaryMaxPaise: f.vacancy.salaryMaxPaise,
    salaryPeriod: f.vacancy.salaryPeriod,
    confirmed: f.vacancy.confirmedAt !== null || f.vacancy.status === 'open',
    label: f.label,
    related: f.related,
    distanceKm: f.distanceKm,
    fromArea: f.fromArea ?? null,
    withinTravel: f.withinTravel,
    kmOverLimit: f.kmOverLimit,
    payGapPaise: f.payGapPaise,
  };
}

import { chatPeopleFor, contactKey, loadLastContact } from '../../common/last-contact/last-contact';
import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OwnTeam, businessesOwnedBy } from '../../common/rbac/own-team';
import { managerRecordWheres } from '../../common/rbac/manager-scope';
import { businessCandidateAccess } from '../business/business-candidate-access';
import { MatchingService } from '../vacancy/matching.service';
import { MatchesService } from '../matches/matches.service';
import { FILLS_A_SEAT } from '../placement/vacancy-fill';
import { callLaneOf } from './call-lane-scope';
import { CallWorkClock, DAY_MS } from './call-work-clock';
import { quickOnboardingOn } from '../business/quick-onboarding';

/** The newest this many open vacancies are read; the filters narrow them on the server before that. */
const CAP = 500;
const PAGE_DEFAULT = 50;
const PAGE_MAX = 200;

export interface VacancyBoardQuery {
  trade?: string;
  area?: string;
  q?: string;
  /** "1": only vacancies whose business may be sent profiles now. */
  ready?: string;
  offset?: string;
  limit?: string;
}

/** Why profiles cannot be sent to the business yet (businessCandidateAccess), or null when they can. */
export type ProfilesBlockedReason = 'first_hire_unpaid' | 'not_verified' | 'paused' | 'suspended';

function count(value: string | undefined, name: string, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new BadRequestException(`${name} must be a whole number`);
  return Math.min(n, max);
}

/**
 * Vacancies tab of the call agent console (owner, 18 Dec 2026: "In agent console they need to see the available vacancies
 * so they can finalise in one call"). Every OPEN vacancy that still has an opening, newest first: the trade, the area and
 * PIN code, the salary and its period, the shift, the openings left, what the owner asked for (gender, experience), the
 * weekly off and the extras, the business's name and code, how many days it has been open, and whether the business may
 * be sent profiles now (agreement signed, ₹499 first hire paid, checked, not paused or suspended). No phone number, no
 * fee or payment amount.
 *
 * Who sees what is the vacancy read of the role table (AGENTS.md §7), the same as GET /vacancies: a call agent and the
 * CEO every vacancy, a Team Lead his own team's businesses, a Manager his own tree's and those with no owner yet.
 */
@Injectable()
export class VacancyBoardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly matching: MatchingService,
    private readonly clock: CallWorkClock,
    private readonly matches: MatchesService,
  ) {}

  async list(user: JwtPayload, query: VacancyBoardQuery) {
    const offset = count(query.offset, 'offset', 0, 100_000);
    const limit = Math.max(1, count(query.limit, 'limit', PAGE_DEFAULT, PAGE_MAX));
    const now = this.clock.now();
    const scope = await this.scopeFor(user);
    // Owner, 19 Dec 2026 ("Vacancies are not shown. We already have some vacancies"): with quick onboarding on, the
    // vacancies agents typed on a business form before it was switched on (still drafts, never asked of the owner by
    // code) are listed too, marked "Saved on a call", so agents can pitch them.
    const listed: Prisma.VacancyWhereInput = quickOnboardingOn()
      ? { OR: [{ status: 'open' }, { status: 'draft', capturedByStaffId: { not: null }, capturedChannel: { in: ['phone_call', 'field_visit'] } }] }
      : { status: 'open' };
    const base: Prisma.VacancyWhereInput = { AND: [listed, { business: { anonymisedAt: null } }, scope] };

    const trade = query.trade?.trim().slice(0, 64) || undefined;
    const area = query.area?.trim().slice(0, 64) || undefined;
    const q = query.q?.trim().slice(0, 64) || undefined;
    const filtered: Prisma.VacancyWhereInput = {
      AND: [
        base,
        ...(trade ? [{ tradeSkill: { equals: trade, mode: 'insensitive' as const } }] : []),
        // The area shown is the vacancy's, else its branch's, else its business's: the filter matches the same one.
        ...(area
          ? [{
              OR: [
                { locality: { equals: area, mode: 'insensitive' as const } },
                { locality: null, branch: { locality: { equals: area, mode: 'insensitive' as const } } },
                { locality: null, OR: [{ branchId: null }, { branch: { locality: null } }], business: { locality: { equals: area, mode: 'insensitive' as const } } },
              ],
            }]
          : []),
        ...(q
          ? [{
              OR: [
                { code: { contains: q, mode: 'insensitive' as const } },
                { tradeSkill: { contains: q, mode: 'insensitive' as const } },
                { roleTitle: { contains: q, mode: 'insensitive' as const } },
                { locality: { contains: q, mode: 'insensitive' as const } },
                { locality: null, branch: { locality: { contains: q, mode: 'insensitive' as const } } },
                { locality: null, business: { locality: { contains: q, mode: 'insensitive' as const } } },
                { business: { name: { contains: q, mode: 'insensitive' as const } } },
                { business: { code: { contains: q, mode: 'insensitive' as const } } },
              ],
            }]
          : []),
      ],
    };

    const [rows, options, lane] = await Promise.all([
      this.prisma.vacancy.findMany({
        where: filtered,
        orderBy: [{ createdAt: 'desc' }, { code: 'desc' }],
        take: CAP,
        select: {
          id: true,
          code: true,
          status: true,
          tradeSkill: true,
          roleTitle: true,
          locality: true,
          city: true,
          headcount: true,
          salaryMinPaise: true,
          salaryMaxPaise: true,
          salaryPeriod: true,
          shift: true,
          workingHours: true,
          weeklyOff: true,
          extras: true,
          genderRequirement: true,
          experienceRequiredYears: true,
          interviewType: true,
          urgency: true,
          startDate: true,
          createdAt: true,
          branch: { select: { name: true, locality: true, pincode: true } },
          business: {
            select: {
              id: true,
              code: true,
              name: true,
              businessType: true,
              locality: true,
              pincode: true,
              verificationStatus: true,
              inPersonOnboardedAt: true,
              fieldVerifiedAt: true,
              autoCheckReasons: true,
              appCheckStatus: true,
              pausedAt: true,
              suspendedAt: true,
              suspendedUntil: true,
              firstHireRequired: true,
              firstHirePaidAt: true,
              firstHirePlan: true,
              agreements: { select: { signedAt: true }, orderBy: { signedAt: 'desc' }, take: 1 },
            },
          },
        },
      }),
      // The filter lists: every trade and area that has an open vacancy in the viewer's scope (not narrowed by the filters).
      this.prisma.vacancy.findMany({ where: base, select: { tradeSkill: true, locality: true, branch: { select: { locality: true } }, business: { select: { locality: true } } }, take: 5000 }),
      user.role === 'call_agent' ? callLaneOf(this.prisma, user.sub) : Promise.resolve(null),
    ]);

    const left = await this.matching.openingsLeft(rows);
    const shaped = rows
      .filter((v) => (left.get(v.id) ?? 0) > 0)
      .map((v) => {
        const access = businessCandidateAccess(v.business, now);
        const b = v.business;
        return {
          id: v.id,
          code: v.code,
          /** A draft saved on a call or shop visit (listed only with quick onboarding on): not open for matching yet. */
          savedOnCall: v.status === 'draft',
          trade: v.tradeSkill,
          roleTitle: v.roleTitle,
          area: v.locality ?? v.branch?.locality ?? b.locality ?? null,
          pincode: v.branch?.pincode ?? b.pincode ?? null,
          city: v.city,
          salaryMinPaise: v.salaryMinPaise,
          salaryMaxPaise: v.salaryMaxPaise,
          salaryPeriod: v.salaryPeriod,
          shift: v.shift,
          workingHours: v.workingHours,
          weeklyOff: v.weeklyOff,
          extras: v.extras,
          genderRequirement: v.genderRequirement,
          experienceRequiredYears: v.experienceRequiredYears,
          interviewType: v.interviewType,
          urgency: v.urgency,
          startDate: v.startDate ? v.startDate.toISOString().slice(0, 10) : null,
          headcount: v.headcount,
          openingsLeft: left.get(v.id) ?? 0,
          createdAt: v.createdAt.toISOString(),
          daysOpen: Math.max(0, Math.floor((now.getTime() - v.createdAt.getTime()) / DAY_MS)),
          branchName: v.branch?.name ?? null,
          business: { id: b.id, code: b.code, name: b.name, businessType: b.businessType },
          profiles: {
            canSend: access.allowed,
            blockedReason: access.allowed ? null : (access.reason as ProfilesBlockedReason),
            agreementSigned: b.agreements.length > 0,
            firstHire: !b.firstHireRequired ? 'not_needed' : b.firstHirePaidAt ? 'paid' : b.firstHirePlan === 'full_at_selection' ? 'at_selection' : 'unpaid',
          },
        };
      })
      .filter((v) => query.ready !== '1' || v.profiles.canSend);

    const distinct = (values: Array<string | null>) =>
      [...new Map(values.filter((x): x is string => !!x && !!x.trim()).map((x) => [x.trim().toLowerCase(), x.trim()])).values()]
        .sort((a, b) => a.localeCompare(b));

    const page = shaped.slice(offset, offset + limit);
    const progress = await this.progressFor(user, page.map((v) => v.id));
    // Standard row (23 Dec 2026): the business's last call and last chat line, chats only where the viewer may read them.
    const contact = await loadLastContact(this.prisma, [...new Set(page.map((v) => v.business.id))].map((id) => ({ type: 'business' as const, id })), { chatPeople: await chatPeopleFor(this.prisma, user) });

    return {
      now: now.toISOString(),
      lane,
      total: shaped.length,
      offset,
      limit,
      // Owner, 20 Dec 2026: each card says what has happened on it (fit · shown · interviews · filled), live.
      rows: page.map((v) => ({ ...v, progress: progress.get(v.id) ?? { fit: null, shown: 0, interviews: 0, filled: 0 }, lastContact: contact.get(contactKey('business', v.business.id)) ?? null })),
      filters: { trades: distinct(options.map((o) => o.tradeSkill)), areas: distinct(options.map((o) => o.locality ?? o.branch?.locality ?? o.business.locality)) },
      // What was applied, so the screen can tell "no vacancy at all" from "none for this filter".
      applied: { trade: trade ?? null, area: area ?? null, q: q ?? null, ready: query.ready === '1' },
    };
  }

  /**
   * Live counts for the cards on one page (owner, 20 Dec 2026): job seekers who fit (the Matches tab's rules, paid or
   * not), job seekers shown to the owner (once each), interviews (not cancelled) and seats filled (fee paid). Numbers
   * only: no name, phone or fee. A failed fit count leaves `fit` empty rather than failing the board.
   */
  private async progressFor(user: JwtPayload, ids: string[]) {
    const out = new Map<string, { fit: number | null; shown: number; interviews: number; filled: number }>();
    if (!ids.length) return out;
    const [fits, intros, interviews, filled] = await Promise.all([
      this.matches.fitCounts(user, ids).catch(() => new Map<string, number>()),
      this.prisma.candidateIntroduction.groupBy({ by: ['vacancyId', 'jobSeekerId'], where: { vacancyId: { in: ids } } }),
      this.prisma.interview.groupBy({ by: ['vacancyId'], where: { vacancyId: { in: ids }, status: { notIn: ['cancelled', 'rescheduled'] } }, _count: { _all: true } }),
      this.prisma.placement.groupBy({ by: ['vacancyId'], where: { vacancyId: { in: ids }, ...FILLS_A_SEAT }, _count: { _all: true } }),
    ]);
    const shown = new Map<string, number>();
    for (const row of intros) if (row.vacancyId) shown.set(row.vacancyId, (shown.get(row.vacancyId) ?? 0) + 1);
    const interviewsBy = new Map(interviews.map((r) => [r.vacancyId, r._count._all]));
    const filledBy = new Map(filled.map((r) => [r.vacancyId, r._count._all]));
    for (const id of ids) out.set(id, { fit: fits.get(id) ?? null, shown: shown.get(id) ?? 0, interviews: interviewsBy.get(id) ?? 0, filled: filledBy.get(id) ?? 0 });
    return out;
  }

  /** The vacancy read of the role table (AGENTS.md §7), as VacancyService.findAll applies it. */
  private async scopeFor(user: JwtPayload): Promise<Prisma.VacancyWhereInput> {
    if (user.role === 'team_lead') return { business: businessesOwnedBy(await new OwnTeam(this.prisma).memberIds(user.sub)) };
    if (user.role === 'manager') return (await managerRecordWheres(this.prisma, user.sub)).vacancy;
    if (user.role === 'call_agent' || user.role === 'ceo') return {};
    throw new ForbiddenException('The vacancies list is for call agents, Team Leads, Managers and the CEO');
  }
}

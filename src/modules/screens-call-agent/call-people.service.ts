import { BadRequestException, Injectable } from '@nestjs/common';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { parseAreas } from '../area/area-filter';
import { callLaneOf, seesJobSeekerLists } from './call-lane-scope';
import { agentOwnedWheres } from '../profile-stuck/profile-stuck.service';
import { FieldPeopleService, ListGroup } from '../screens-field/field-people.service';
import { attachLastContact } from '../../common/last-contact/last-contact';
import { vacancyTrades } from '../ceo-portal/ceo-businesses.service';
import { LIVE_VACANCY_STATUSES } from '../vacancy/live-vacancy-count';

export type ListFilter = 'all' | ListGroup;
const FILTERS: readonly ListFilter[] = ['all', 'needs_action', 'waiting_tl', 'active', 'done'];
/** The newest this many of each kind are worked out and sorted (needs action first). */
const CAP = 200;
const PAGE_DEFAULT = 25;
const PAGE_MAX = 100;

export interface ListQuery {
  q?: string;
  filter?: string;
  offset?: string;
  limit?: string;
  /** 3 Dec: needs_action (default, needs action first), newest, oldest or name (A–Z). */
  sort?: string;
  /** Owner, 21 Dec 2026: comma-separated area names (area-filter.ts). */
  areas?: string;
}

const SORTS = ['needs_action', 'newest', 'oldest', 'name'] as const;
type ListSort = (typeof SORTS)[number];

/**
 * The call agent console lists (Master Guide rev 210, "Call agent console lists, decided 23 Nov"):
 * My job seekers, My businesses and My referral partners. The rows and their rules are Laboura
 * Field's (FieldPeopleService, PR #184) with the call agent as viewer; whose people are listed is
 * the owner rule of the "Stuck registrations" list (agentOwnedWheres): a job seeker or partner
 * assigned to him, else registered by him; a business whose account agent he is, else whose lead
 * he created. Each answer has the counts for the filter chips (All · Needs action · Waiting for
 * Team Lead · Active · Done), needs-action rows first, and one page of rows ("Load more" asks for
 * the next offset). Phone numbers leave as their last 4 digits; no rupee amounts.
 */
@Injectable()
export class CallPeopleService {
  constructor(
    private readonly people: FieldPeopleService,
    private readonly prisma: PrismaService,
  ) {}

  async jobSeekers(user: JwtPayload, query: ListQuery) {
    // 12 Dec 2026: a matchmaker-lane agent works businesses, not job seekers: his job seeker list is empty (server-side).
    if (!seesJobSeekerLists(await callLaneOf(this.prisma, user.sub))) return page({ query: query.q ?? '', results: [] }, query);
    const owned = agentOwnedWheres(user.sub);
    const list = await this.people.jobSeekers({ sub: user.sub, role: user.role }, query.q, { viewer: 'call_agent', seekers: owned.seeker, take: CAP, areas: parseAreas(query.areas) });
    return this.withLastContact(page(list, query), 'job_seeker', user.sub);
  }

  /** Standard row (23 Dec 2026): the last call and last chat line of the rows on this page; he reads chats that are his or nobody's. */
  private async withLastContact<P extends { results: Array<{ id: string }> }>(answer: P, type: 'job_seeker' | 'business', staffId: string): Promise<P> {
    const results = await attachLastContact(this.prisma, answer.results, (r) => ({ type, id: r.id }), { chatPeople: [staffId] });
    return { ...answer, results };
  }

  /** The Area filter's choices for My job seekers: only his own people count (the lane rule of the list applies). */
  async jobSeekerAreas(user: JwtPayload) {
    if (!seesJobSeekerLists(await callLaneOf(this.prisma, user.sub))) return { areas: [] };
    return this.people.jobSeekerAreas({ sub: user.sub, role: user.role }, { seekers: agentOwnedWheres(user.sub).seeker });
  }

  /** The Area filter's choices for My businesses: the shop areas of his own businesses. */
  async businessAreas(user: JwtPayload) {
    return this.people.businessAreas({ sub: user.sub, role: user.role }, { businesses: agentOwnedWheres(user.sub).business });
  }

  async businesses(user: JwtPayload, query: ListQuery) {
    const owned = agentOwnedWheres(user.sub);
    const list = await this.people.businesses({ sub: user.sub, role: user.role }, query.q, { viewer: 'call_agent', businesses: owned.business, take: CAP, areas: parseAreas(query.areas) });
    // 21 Dec 2026 (owner): each business card says what it is hiring for, with the offered salary (one extra query).
    const ids = list.results.map((b) => b.id);
    const vacancies = ids.length
      ? await this.prisma.vacancy.findMany({
          where: { businessId: { in: ids }, status: { in: LIVE_VACANCY_STATUSES } },
          select: { businessId: true, tradeSkill: true, roleTitle: true, headcount: true, salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true },
        })
      : [];
    const byBusiness = new Map<string, typeof vacancies>();
    for (const v of vacancies) byBusiness.set(v.businessId!, [...(byBusiness.get(v.businessId!) ?? []), v]);
    return this.withLastContact(page({ ...list, results: list.results.map((b) => ({ ...b, vacancyTrades: vacancyTrades(byBusiness.get(b.id) ?? []) })) }, query), 'business', user.sub);
  }

  async referrals(user: JwtPayload, query: ListQuery) {
    const owned = agentOwnedWheres(user.sub);
    const list = await this.people.referrals(query.q, { viewer: 'call_agent', referrals: owned.referral, take: CAP });
    return page(list, query);
  }
}

/** One page of rows under a filter chip, with every chip's count. */
export function page<T extends { row: { group: ListGroup }; name?: string; registeredAt?: string }>(list: { query: string; results: T[] }, query: ListQuery) {
  const filter = (query.filter ?? 'all') as ListFilter;
  if (!FILTERS.includes(filter)) throw new BadRequestException('filter must be all, needs_action, waiting_tl, active or done');
  const sort = (query.sort || 'needs_action') as ListSort;
  if (!SORTS.includes(sort)) throw new BadRequestException('sort must be needs_action, newest, oldest or name');
  list = { ...list, results: sorted(list.results, sort) };
  const offset = whole(query.offset, 0, 'offset');
  const limit = Math.min(PAGE_MAX, Math.max(1, whole(query.limit, PAGE_DEFAULT, 'limit')));
  const counts: Record<ListFilter, number> = { all: list.results.length, needs_action: 0, waiting_tl: 0, active: 0, done: 0 };
  for (const r of list.results) counts[r.row.group] += 1;
  const under = filter === 'all' ? list.results : list.results.filter((r) => r.row.group === filter);
  const results = under.slice(offset, offset + limit);
  return {
    query: list.query,
    filter,
    counts,
    total: under.length,
    results,
    nextOffset: offset + limit < under.length ? offset + limit : null,
  };
}

/** 3 Dec (handover question 9): Newest, Oldest and A–Z on top of the needs-action-first order. */
function sorted<T extends { name?: string; registeredAt?: string }>(rows: T[], sort: ListSort): T[] {
  if (sort === 'needs_action') return rows;
  const copy = [...rows];
  if (sort === 'name') return copy.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'en', { sensitivity: 'base' }));
  const time = (row: T) => (row.registeredAt ? Date.parse(row.registeredAt) : 0);
  return copy.sort((a, b) => (sort === 'newest' ? time(b) - time(a) : time(a) - time(b)));
}

function whole(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === '') return fallback;
  if (!/^\d{1,5}$/.test(value)) throw new BadRequestException(`${name} must be a whole number`);
  return Number(value);
}

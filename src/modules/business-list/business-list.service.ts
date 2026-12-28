/**
 * The Businesses list (prototype Businesses, 28 Dec 2026): tiles and tables, the rows with filters, sort and tabs, the
 * filter counts, and the download. One date range (IST days, by the day the business registered) drives all of them.
 * Money: rupee totals and each row's amounts go to the CEO only; everyone else gets counts. Read-only but for the
 * download's audit row.
 */
import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { exportAuditFilters } from '../../common/audit/export-audit';
import { recordFullNumberSearch } from '../../common/phone/full-number-search';
import { parseIndianMobile, phoneSearchWhere } from '../../common/phone/indian-mobile';
import { shownNumber } from '../../common/phone/shown-number';
import { PrismaService } from '../../common/prisma/prisma.service';
import { areaNameKey } from '../area/area.service';
import { DAY_MS, istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';
import { agentOwnedWheres } from '../profile-stuck/profile-stuck.service';
import { CsvValue, rupees, toCsv } from '../finance/finance-csv';
import { Actor, BusinessFact, BusinessFactsService, ListSection, received } from './business-facts.service';
import {
  blockerOf, businessStuck, cardButton, cardSteps, liveVacancies, moneyCounts, nowLine, peopleWanted, stepTile, tabOf,
  vacancyBucket, vacancyStuck, vacancyTile, workTable, ListTab, readyVacancies,
} from './business.rules';

export const FILTER_KEYS = [
  'agreement', 'first499', 'send', 'work', 'areas', 'region', 'handledBy', 'addedBy', 'openFor', 'interviews', 'type', 'size',
  'papers', 'visit', 'contact', 'heard',
] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export const SORTS = ['needs', 'paid_oldest', 'refund_soonest', 'people', 'newest', 'name'] as const;
export type Sort = (typeof SORTS)[number];
const TABS: readonly ListTab[] = ['needs', 'waiting', 'on_track'];
const PAGE_DEFAULT = 60;
const PAGE_MAX = 200;
const MAX_VALUES = 40;

export type ListQuery = Partial<Record<FilterKey | 'from' | 'to' | 'q' | 'sort' | 'tab' | 'page' | 'pageSize' | 'section' | 'what' | 'format', string>>;

interface Parsed {
  from: Date | null;
  to: Date | null;
  selected: Array<[FilterKey, Set<string>]>;
  q: string;
  section: ListSection;
}

function dayOf(value: string | undefined, name: string): Date | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) throw new BadRequestException(`${name} is a date like 2026-12-28`);
  return istStartOfDay(value);
}

const listOf = (value: string | undefined) => [...new Set((value ?? '').split(',').map((v) => v.trim()).filter(Boolean))].slice(0, MAX_VALUES);

export function parseQuery(q: ListQuery): Parsed {
  const from = dayOf(q.from, 'from');
  const last = dayOf(q.to, 'to');
  const section = q.section || 'all';
  if (section !== 'all' && section !== 'team' && section !== 'unassigned') throw new BadRequestException('section is team, unassigned or all');
  return {
    from,
    to: last ? new Date(last.getTime() + DAY_MS) : null,
    selected: FILTER_KEYS.map((k): [FilterKey, Set<string>] => [k, new Set(listOf(q[k]).map((v) => (k === 'areas' ? areaNameKey(v) : v)))]).filter(([, v]) => v.size > 0),
    q: (q.q ?? '').trim().slice(0, 80),
    section,
  };
}

const openBand = (days: number) => (days <= 2 ? 'd0_2' : days <= 4 ? 'd3_4' : days <= 6 ? 'd5_6' : days <= 13 ? 'd7_13' : 'd14');

/** The values one business has for one filter. A filter keeps a business when any of them is picked, so the counts match the rows. */
export function filterValues(b: BusinessFact, key: FilterKey, now: Date): string[] {
  const live = liveVacancies(b);
  switch (key) {
    case 'agreement': return [b.signed ? 'signed' : b.agreementLinkAt ? 'link_sent' : 'not_sent'];
    case 'first499': return [b.link499, ...(b.promise?.state === 'running' && b.promise.daysLeft <= 7 ? ['refund_7d'] : [])];
    case 'send': return live.length ? [...new Set(live.map((v) => {
      const bucket = vacancyBucket(b, v);
      return bucket === 'ready' ? 'ready' : bucket === 'agreement_not_signed' ? 'stuck_agreement' : bucket === 'owner_not_confirmed' ? 'stuck_owner' : bucket === 'waiting_check' ? 'stuck_check' : 'on_hold';
    }))] : ['no_vacancy'];
    case 'work': return [...new Set(live.map((v) => v.trade))];
    case 'areas': return b.area?.trim() ? [areaNameKey(b.area)] : [];
    case 'region': return [b.zone === 1 ? 'bengaluru' : 'outside'];
    case 'handledBy': return [b.accountAgentId ?? 'none'];
    case 'addedBy': return [b.addedById ?? 'none'];
    case 'openFor': return [...new Set(live.map((v) => openBand(Math.floor((now.getTime() - v.createdAt.getTime()) / DAY_MS))))];
    case 'interviews': {
      const out = [
        ...(b.interviewsBooked ? ['booked'] : []), ...(b.selected ? ['selected'] : []), ...(b.joined ? ['joined'] : []),
        ...(b.placements.some((p) => p.replacementNumber > 0 || p.status === 'dropped_out') ? ['replacement'] : []),
      ];
      return out.length ? out : ['none'];
    }
    case 'type': return b.type ? [b.type] : [];
    case 'size': return b.size ? [b.size] : [];
    case 'papers': return [...(b.hasGst ? ['gst'] : []), ...(b.hasFssai ? ['fssai'] : [])];
    case 'visit': return [b.visited ? 'done' : 'not_done'];
    case 'contact': return [
      ...(b.waitingForReply ? ['waiting'] : []), ...(b.neverCalled ? ['never_called'] : []),
      ...(!b.lastContactAt || now.getTime() - b.lastContactAt.getTime() >= 3 * DAY_MS ? ['quiet_3d'] : []),
    ];
    case 'heard': return b.heardFrom ? [b.heardFrom] : [];
  }
}

export const applyFilters = (facts: BusinessFact[], selected: Parsed['selected'], now: Date) =>
  facts.filter((b) => selected.every(([key, wanted]) => filterValues(b, key, now).some((v) => wanted.has(v))));

const TAB_ORDER: Record<ListTab, number> = { needs: 0, waiting: 1, on_track: 2 };
const oldest = (a: BusinessFact, b: BusinessFact) => a.createdAt.getTime() - b.createdAt.getTime() || a.code.localeCompare(b.code);

export function sortFacts(facts: BusinessFact[], sort: Sort): BusinessFact[] {
  const refundAt = (b: BusinessFact) => (b.promise?.state === 'running' ? b.promise.daysLeft : Number.MAX_SAFE_INTEGER);
  const by: Record<Sort, (a: BusinessFact, b: BusinessFact) => number> = {
    needs: (a, b) => TAB_ORDER[tabOf(a)] - TAB_ORDER[tabOf(b)] || oldest(a, b),
    paid_oldest: (a, b) => Number(b.paid499) - Number(a.paid499) || oldest(a, b),
    refund_soonest: (a, b) => refundAt(a) - refundAt(b) || oldest(a, b),
    people: (a, b) => peopleWanted(b) - peopleWanted(a) || oldest(a, b),
    newest: (a, b) => oldest(b, a),
    name: (a, b) => a.name.localeCompare(b.name),
  };
  return [...facts].sort(by[sort]);
}

@Injectable()
export class BusinessListService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly facts: BusinessFactsService,
    private readonly audit: AuditService,
  ) {}

  /** The businesses the viewer's list holds, in the date range (and matching the search box, when given). */
  private async scoped(actor: Actor, parsed: Parsed, search: boolean, now: Date) {
    const and: Prisma.BusinessWhereInput[] = [];
    let seekers: Prisma.JobSeekerWhereInput | null = null;
    if (actor.role === 'call_agent') and.push(agentOwnedWheres(actor.id).business);
    else {
      const wheres = await this.facts.sectionWheres(actor, parsed.section);
      if (wheres) {
        and.push(wheres.business);
        seekers = wheres.seeker;
      }
    }
    const banned = await this.facts.bannedIds();
    if (banned.length) and.push({ id: { notIn: banned } });
    if (parsed.from) and.push({ createdAt: { gte: parsed.from } });
    if (parsed.to) and.push({ createdAt: { lt: parsed.to } });
    if (search && parsed.q) and.push(await this.searchWhere(actor, parsed.q));
    return this.facts.load({ AND: and }, seekers, now);
  }

  /** Name, owner or code; a phone only by its last 4 or the full number (the CEO: any run of digits). */
  private async searchWhere(actor: Actor, q: string): Promise<Prisma.BusinessWhereInput> {
    const full = parseIndianMobile(q);
    if (full) await recordFullNumberSearch(this.prisma, this.audit, actor, 'business_list', full);
    const phone = phoneSearchWhere(q, { contains: actor.role === 'ceo' });
    const contains = { contains: q, mode: 'insensitive' as const };
    return { OR: [{ name: contains }, { legalName: contains }, { ownerName: contains }, { code: contains }, ...(phone ? [phone] : [])] };
  }

  async summary(actor: Actor, query: ListQuery, now: Date = new Date()) {
    const { facts, resolver, truncated } = await this.scoped(actor, parseQuery(query), false, now);
    const money = actor.role === 'ceo';
    const counts = moneyCounts(facts);

    // Every next hire after a business's first, by what is owed on it.
    const later = facts.flatMap((b) => b.placements.filter((p) => p.replacementNumber === 0).slice(1));
    const refunds = facts.flatMap((b) => b.payments.filter((p) => p.type === 'refund' && !['rejected', 'cancelled', 'failed'].includes(p.status)));
    const due = facts.flatMap((b) => b.payments.filter((p) => ['placement_fee', 'replacement_upgrade', 'guarantee_upgrade'].includes(p.type) && ['pending', 'processing'].includes(p.status)));
    const amount = (p: { amount: number; expectedAmountPaise: number | null }) => p.expectedAmountPaise ?? p.amount;
    const sum = <T>(rows: T[], of: (row: T) => number) => rows.reduce((s, r) => s + of(r), 0);
    const receivedRows = facts.flatMap((b) => b.payments.filter((p) => p.type !== 'refund' && received(p) && p.amount > 0));

    const vacancyRows = facts
      .flatMap((b) => liveVacancies(b).map((v) => ({ b, v })))
      .sort((a, z) => a.v.createdAt.getTime() - z.v.createdAt.getTime() || a.v.code.localeCompare(z.v.code));

    const payRows = facts.filter((b) => liveVacancies(b).length > 0 || b.paid499);
    const withPeople = payRows.filter((b) => peopleWanted(b) > 0);
    const starters = withPeople.filter((b) => b.plan === 'starter');

    const paying = facts.filter((b) => b.promise !== null).sort((a, z) => a.promise!.daysLeft - z.promise!.daysLeft || oldest(a, z));

    return {
      showsMoney: money,
      truncated,
      chips: {
        suspended: facts.filter((b) => b.suspended).length,
        refundSoon: facts.filter((b) => b.promise?.state === 'running' && b.promise.daysLeft <= 7).length,
      },
      steps: stepTile(facts),
      money: {
        ...counts,
        nextHires: {
          peopleNeeded: sum(facts, (b) => Math.max(0, peopleWanted(b) - 1)),
          selected: later.length,
          due: later.filter((p) => !p.paidAt).length,
          paid: later.filter((p) => p.paidAt).length,
        },
        refunds: { asked: refunds.length, paidBack: refunds.filter(received).length },
        ...(money
          ? {
            receivedPaise: sum(receivedRows, (p) => p.amount),
            duePaise: sum(due, amount),
            refundedPaise: sum(refunds.filter(received), (p) => p.amount),
          }
          : {}),
      },
      vacancies: vacancyTile(facts),
      promise: {
        total: paying.length,
        ...(money ? { paidPaise: sum(paying.flatMap((b) => b.payments.filter((p) => p.type === 'first_hire_fee' && received(p))), (p) => p.amount) } : {}),
        rows: paying.map((b) => {
          const live = liveVacancies(b);
          const first = readyVacancies(b)[0] ?? live[0] ?? null;
          return {
            id: b.id, code: b.code, name: b.name, ...b.promise!,
            covers: b.plan === 'starter' ? 'first_person' : 'part_of_percent',
            firstVacancy: first ? { id: first.id, trade: first.trade } : null,
            vacancies: live.length,
            people: peopleWanted(b),
            blocker: blockerOf(b),
            jobSeekers: first ? { trade: first.trade, ...first.pool } : null,
            nextStep: nowLine(b).code,
          };
        }),
      },
      whoPays: {
        totals: {
          businesses: withPeople.length,
          people: sum(withPeople, peopleWanted),
          firstAt499: { total: starters.length, paid: starters.filter((b) => b.paid499).length, notPaid: starters.filter((b) => !b.paid499).length },
          firstAtPercent: withPeople.length - starters.length,
          laterPeople: sum(withPeople, (b) => peopleWanted(b) - 1),
        },
        rows: payRows.map((b) => ({
          id: b.id, code: b.code, name: b.name, area: b.area,
          signed: b.signed,
          plan: b.plan,
          vacancies: liveVacancies(b).map((v) => ({ id: v.id, trade: v.trade, headcount: v.headcount, salaryMinPaise: v.salaryMinPaise, salaryMaxPaise: v.salaryMaxPaise, salaryPeriod: v.salaryPeriod })),
          people: peopleWanted(b),
          first499: { state: b.link499, at: b.paid499At ?? b.link499At },
          laterPeople: Math.max(0, peopleWanted(b) - 1),
        })),
      },
      vacancyRows: vacancyRows.map(({ b, v }) => ({
        id: v.id, code: v.code, trade: v.trade,
        business: { id: b.id, code: b.code, name: b.name, area: b.area },
        headcount: v.headcount,
        salaryMinPaise: v.salaryMinPaise, salaryMaxPaise: v.salaryMaxPaise, salaryPeriod: v.salaryPeriod,
        openDays: Math.floor((now.getTime() - v.createdAt.getTime()) / DAY_MS),
        state: vacancyBucket(b, v),
        stuck: vacancyStuck(b, v),
        accessBlocker: v.accessBlocker,
        paidFor: paidFor(b, v.id),
        jobSeekers: v.pool,
      })),
      work: workTable(facts, (t) => resolver.key(t)),
    };
  }

  async rows(actor: Actor, query: ListQuery, now: Date = new Date()) {
    const parsed = parseQuery(query);
    const sort = (query.sort || 'needs') as Sort;
    if (!SORTS.includes(sort)) throw new BadRequestException(`sort is one of ${SORTS.join(', ')}`);
    const tab = query.tab as ListTab | undefined;
    if (tab && !TABS.includes(tab)) throw new BadRequestException(`tab is one of ${TABS.join(', ')}`);
    const page = Math.max(1, Math.floor(Number(query.page)) || 1);
    const pageSize = Math.min(PAGE_MAX, Math.max(1, Math.floor(Number(query.pageSize)) || PAGE_DEFAULT));

    const { facts, truncated } = await this.scoped(actor, parsed, true, now);
    const matched = applyFilters(facts, parsed.selected, now);
    const tabs = { needs: 0, waiting: 0, on_track: 0 };
    for (const b of matched) tabs[tabOf(b)] += 1;
    const chosen = sortFacts(tab ? matched.filter((b) => tabOf(b) === tab) : matched, sort);
    const shown = chosen.slice((page - 1) * pageSize, page * pageSize);
    const staff = await this.facts.staff(shown.flatMap((b) => [b.accountAgentId, b.addedById]));
    return {
      total: facts.length,
      matched: matched.length,
      shown: shown.length,
      page,
      pageSize,
      truncated,
      tabs,
      rows: shown.map((b) => ({
        id: b.id, code: b.code, name: b.name,
        phone: shownNumber(b.phone),
        area: b.area, type: b.type, typeOther: b.typeOther,
        registeredAt: b.createdAt,
        tab: tabOf(b),
        stuck: businessStuck(b),
        signed: b.signed,
        suspended: b.suspended,
        paused: b.paused,
        steps: cardSteps(b),
        now: nowLine(b),
        button: cardButton(b),
        plan: b.plan,
        first499: { state: b.link499, at: b.paid499At ?? b.link499At, recordedByHand: b.promise?.recordedByHand ?? false },
        refund: b.promise ? { state: b.promise.state, daysLeft: b.promise.daysLeft, deadline: b.promise.deadline } : null,
        vacancies: liveVacancies(b).map((v) => ({ id: v.id, code: v.code, trade: v.trade, headcount: v.headcount, salaryMinPaise: v.salaryMinPaise, salaryMaxPaise: v.salaryMaxPaise, salaryPeriod: v.salaryPeriod, jobSeekers: v.pool })),
        accountAgent: b.accountAgentId ? staff.get(b.accountAgentId) ?? null : null,
        addedBy: b.addedById ? staff.get(b.addedById) ?? null : null,
      })),
    };
  }

  /** Each filter's choices and how many businesses of the date range have each. */
  async filterCounts(actor: Actor, query: ListQuery, now: Date = new Date()) {
    const { facts } = await this.scoped(actor, parseQuery(query), false, now);
    const [staff, areaRows] = await Promise.all([
      this.facts.staff(facts.flatMap((b) => [b.accountAgentId, b.addedById])),
      this.prisma.area.findMany({ select: { name: true, nameKey: true } }),
    ]);
    const areaNames = new Map(areaRows.map((a) => [a.nameKey, a.name]));
    for (const b of facts) if (b.area?.trim() && !areaNames.has(areaNameKey(b.area))) areaNames.set(areaNameKey(b.area), b.area.trim());
    const label = (key: FilterKey, value: string) =>
      key === 'areas' ? areaNames.get(value) ?? value : key === 'handledBy' || key === 'addedBy' ? staff.get(value)?.name ?? null : null;
    const facets = Object.fromEntries(FILTER_KEYS.map((key) => {
      const counts = new Map<string, number>();
      for (const b of facts) for (const v of new Set(filterValues(b, key, now))) counts.set(v, (counts.get(v) ?? 0) + 1);
      return [key, [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        // The area filter takes names, as every other list does.
        .map(([value, count]) => ({ value: key === 'areas' ? areaNames.get(value) ?? value : value, label: label(key, value), count }))];
    })) as Record<FilterKey, Array<{ value: string; label: string | null; count: number }>>;
    return { total: facts.length, facets };
  }

  /**
   * The Excel file (CSV with a BOM): one line per open vacancy, or one for a business with none. CEO and Manager only;
   * a Manager's file has their own section and no money column. Audited with the row count and filters, never the
   * search text.
   */
  async export(actor: Actor, query: ListQuery, now: Date = new Date()): Promise<{ filename: string; csv: string }> {
    if (actor.role !== 'ceo' && actor.role !== 'manager') throw new ForbiddenException('Only a Manager or the CEO may download lists');
    if (query.format && query.format !== 'csv') throw new BadRequestException('format is csv');
    const what = query.what || 'all';
    if (what !== 'all' && what !== 'filtered') throw new BadRequestException('what is all or filtered');
    const parsed = parseQuery(query);
    const money = actor.role === 'ceo';
    const { facts } = await this.scoped(actor, parsed, what === 'filtered', now);
    const chosen = what === 'filtered' ? applyFilters(facts, parsed.selected, now).filter((b) => !query.tab || tabOf(b) === query.tab) : facts;
    const staff = await this.facts.staff(chosen.flatMap((b) => [b.accountAgentId, b.addedById]));

    const header = [
      'Business code', 'Business', 'Legal name', 'Owner', 'Contact person', 'Contact role', 'Phone', 'WhatsApp number', 'Area', 'PIN code', 'Type',
      'Registered on', 'Added by', 'Account agent', 'Agreement signed on', 'Agreement version', 'Way to pay', 'First hire payment', 'First hire paid on',
      'Refund date', 'Vacancy code', 'Work', 'People', 'Salary from', 'Salary up to', 'Salary period', 'Vacancy status', 'Stuck because',
      'Job seekers of this work', 'Of them paid', 'Interviews booked', 'Selected', 'Joined', 'Where it stands',
      ...(money ? ['Total received (Rs)', 'Total refunded (Rs)'] : []),
    ];
    const lines: CsvValue[][] = [];
    for (const b of sortFacts(chosen, 'newest')) {
      const live = liveVacancies(b);
      for (const [i, v] of (live.length ? live : [null]).entries()) {
        lines.push([
          b.code, b.name, b.legalName, b.ownerName, b.contactName, b.contactRole, shownNumber(b.phone), b.whatsappPhone ? shownNumber(b.whatsappPhone) : '',
          b.area, b.pincode, b.type, istDayKey(b.createdAt), staff.get(b.addedById ?? '')?.name ?? '', staff.get(b.accountAgentId ?? '')?.name ?? '',
          b.signedAt ? istDayKey(b.signedAt) : 'not signed', b.agreementVersion,
          b.plan === 'starter' ? 'First person fixed fee' : b.plan === 'guarantee' ? 'Percentage, part now' : 'Percentage at selection',
          b.link499.replace(/_/g, ' '), b.paid499At ? istDayKey(b.paid499At) : '', b.promise?.state === 'running' ? b.promise.deadline : '',
          v?.code, v?.trade, v?.headcount, v?.salaryMinPaise != null ? rupees(v.salaryMinPaise) : '', v?.salaryMaxPaise != null ? rupees(v.salaryMaxPaise) : '',
          v?.salaryPeriod, v?.status.replace(/_/g, ' '), v ? vacancyStuck(b, v).map((s) => s.replace(/_/g, ' ')).join('; ') : 'no vacancy',
          v?.pool.total, v?.pool.paid, b.interviewsBooked, b.selected, b.joined, tabOf(b).replace(/_/g, ' '),
          // Once per business, so a column total never counts a payment twice.
          ...(money
            ? i === 0
              ? [
                rupees(b.payments.filter((p) => p.type !== 'refund' && received(p)).reduce((s, p) => s + p.amount, 0)),
                rupees(b.payments.filter((p) => p.type === 'refund' && received(p)).reduce((s, p) => s + p.amount, 0)),
              ]
              : ['', '']
            : []),
        ]);
      }
    }
    await this.audit.log({
      actorId: actor.id,
      action: 'business.list_exported',
      entityType: 'business_list',
      entityCode: '/lists/businesses/export',
      after: { rows: lines.length, businesses: chosen.length, what, filters: exportAuditFilters({ ...query, format: undefined }) },
    });
    // A salary is a work detail a Manager sees; the BOM makes Excel read the file as UTF-8.
    const csv = toCsv(header, lines.map((row) => row.map((c) => (c === null || c === undefined ? '' : c))), actor.role);
    return { filename: `laboura-businesses-${istDayKey(now)}.csv`, csv: `\uFEFF${csv}` };
  }
}

/** Whether this vacancy is paid for, without an amount. */
export function paidFor(b: BusinessFact, vacancyId: string): { state: string; covered: number; openings: number } {
  const v = b.vacancies.find((x) => x.id === vacancyId)!;
  const mine = b.placements.filter((p) => p.vacancyId === vacancyId && p.paidAt).length;
  if (mine > 0) return { state: mine >= v.headcount ? 'paid_all' : 'paid_some', covered: mine, openings: v.headcount };
  if (b.paid499) {
    // Until the first person is chosen the first fee belongs to the oldest open vacancy (owner, 23 Dec 2026).
    const credited = b.placements.some((p) => p.paidAt && p.firstHireCreditPaise > 0);
    const first = !credited && b.vacancies.find((x) => x.status === 'open');
    return first && first.id === vacancyId
      ? { state: 'covered_by_first_fee', covered: 1, openings: v.headcount }
      : { state: 'paid_on_another_vacancy', covered: 0, openings: v.headcount };
  }
  return { state: b.link499 === 'at_selection' ? 'at_selection' : b.link499 === 'link_sent' ? 'link_sent_not_paid' : 'not_paid', covered: 0, openings: v.headcount };
}

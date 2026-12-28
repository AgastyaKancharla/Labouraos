import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { areaKmByName } from '../vacancy/travel-distance';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { BANNED_STATUS, NOT_BANNED_SEEKER, ONLY_BANNED_SEEKER } from '../../common/banned/not-banned';
import { isTestSetup } from '../../common/customer-auth/customer-otp-test-mode';
import { attachLastContact, chatPeopleFor, contactKey, loadLastContact } from '../../common/last-contact/last-contact';
import { isCurrentGuaranteeRefund, LIVE_REFUND_STATUSES } from '../../common/money/current-guarantee-refund';
import { refundGuaranteeDeadline } from '../../common/money/money';
import { BALANCE_PAYMENT_TYPE, paidInTotalPaise } from '../../common/money/two-part-fee';
import { mobileLookupValues, phoneSearchWhere } from '../../common/phone/indian-mobile';
import { PrismaService } from '../../common/prisma/prisma.service';
import { contains, daysLeft, RECEIVED_STATUSES } from '../ceo-portal/ceo-common';
import { SELECTED_OR_WORKING_PLACEMENT, TEST_SEEKER_CODE_PREFIX } from '../ceo-portal/ceo-job-seekers.service';
import { NO_CLOCK_STATUSES } from '../ceo-portal/job-seeker-clock';
import { eitherWheres } from '../ceo-portal/record-scope';
import { loadStandingWithdrawals } from '../consent/consent-withdrawal-state';
import { JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';
import { evaluateJobSeekerRefundEligibility } from '../job-seeker/job-seeker-refund-eligibility';
import { linkTakesPayment } from '../job-seeker/registration-journey';
import { PricingService } from '../pricing/pricing.service';
import { callLaneOf, seesJobSeekerLists } from '../screens-call-agent/call-lane-scope';
import { agentOwnedWheres } from '../profile-stuck/profile-stuck.service';
import { ManagerRecordsService } from '../screens-manager/manager-records.service';
import { parseSection } from '../screens-manager/record-section-scope';
import { TeamLeadRecordsService } from '../screens-team-lead/team-lead-records.service';
import { seekerPaymentKind } from '../list-graphs/list-graphs.rules';
import { loadTradeResolver, TradeResolver } from '../trade/related-trades';
import { LIVE_VACANCY_STATUSES } from '../vacancy/live-vacancy-count';
import { csvOf } from './job-seeker-list.csv';
import { buildFacets, buildTiles, Filters, OpenVacancy, parseFilters, parseRange, passes, Person, sortPeople, toRow, tradeLines } from './job-seeker-list.rules';
import { ListRole, ListRow } from './job-seeker-list.types';
import { firstPaymentPrices } from '../pricing/first-payment-price';

export interface ListViewer {
  id: string;
  role: ListRole;
}

export type ListQueryString = Record<string, unknown>;

export const EXPORT_ACTION = 'job_seeker.list_exported';
const MAX_PEOPLE = 20000;
const PAGE_DEFAULT = 60;
const PAGE_MAX = 100;
/** Hit reasons that end the day-30 refund (the same list the "refunds due" list uses). */
const REFUND_ENDING_HITS = ['offer_declined', 'offer_no_reply', 'interview_no_show', 'offer_rejected'];
const DEAD_PLACEMENTS = ['cancelled', 'dropped_out', 'replaced', 'rejected'];

interface Scope {
  people: Prisma.JobSeekerWhereInput;
  vacancies: Prisma.VacancyWhereInput;
  /** A matchmaker-lane call agent has no job seeker list. */
  nobody?: boolean;
}

interface Loaded {
  people: Person[];
  resolver: TradeResolver;
  vacancies: OpenVacancy[];
  maxHits: number;
  truncated: boolean;
  range: { from: string | null; to: string | null };
}

const latest = <T>(rows: T[], at: (r: T) => Date): T | null => rows.reduce<T | null>((best, r) => (!best || at(r) > at(best) ? r : best), null);
const newer = (a: Date | null, b: Date | null | undefined) => (b && (!a || b > a) ? b : a);
const groupBy = <T>(rows: T[], key: (r: T) => string | null | undefined) => {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    if (!k) continue;
    const list = out.get(k);
    if (list) list.push(row);
    else out.set(k, [row]);
  }
  return out;
};

/**
 * The one job seeker list (one-page rollout, 28 Dec 2026): tiles, trade table, filters with counts, rows and the
 * download, all from the same people. Read-only apart from the audit row of a download.
 */
@Injectable()
export class JobSeekerListService {
  private readonly log = new Logger(JobSeekerListService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly audit: AuditService,
    private readonly managerRecords: ManagerRecordsService,
    private readonly teamLeadRecords: TeamLeadRecordsService,
  ) {}

  private clock(): Date {
    return new Date();
  }

  // ----- answers ---------------------------------------------------------------------------------------------------

  async rows(viewer: ListViewer, q: ListQueryString) {
    const filters = parseFilters(q);
    const page = this.int(q.page, 'page', 1, 100000);
    const pageSize = this.int(q.pageSize, 'pageSize', PAGE_DEFAULT, PAGE_MAX);
    const data = await this.load(viewer, q);
    const found = await this.filtered(viewer, q, filters, data);
    const tabs = { needs_us: 0, waiting: 0, on_track: 0, ended: 0 };
    const all: ListRow[] = sortPeople(found, filters.sort).map((p) => toRow(p, data.maxHits, viewer.role !== 'manager'));
    for (const row of all) tabs[row.attention] += 1;
    const chatPeople = await chatPeopleFor(this.prisma, { sub: viewer.id, role: viewer.role });
    const rows = await attachLastContact(this.prisma, all.slice((page - 1) * pageSize, page * pageSize), (r) => ({ type: 'job_seeker', id: r.id }), { chatPeople });
    // Their own words beside "waiting for our reply", only where the viewer may read the chat.
    for (const row of rows) {
      const chat = row.lastContact?.chat;
      if (chat?.from === 'them' && (row.attention === 'needs_us' || row.now === 'Never called')) row.now = `${row.now} · “${chat.text}”`;
    }
    return { rows, total: all.length, page, pageSize, tabs, registered: data.people.filter((p) => p.status !== BANNED_STATUS).length, truncated: data.truncated };
  }

  /** The tiles and the trade table follow the date range only; the filter bar narrows the rows and the download. */
  async summary(viewer: ListViewer, q: ListQueryString) {
    const data = await this.load(viewer, q);
    const trades = tradeLines(data.people, data.vacancies, data.resolver);
    return { ...data.range, truncated: data.truncated, ...buildTiles(data.people, viewer.role === 'ceo'), trades, tradeCount: trades.length };
  }

  async facets(viewer: ListViewer, q: ListQueryString) {
    const data = await this.load(viewer, q);
    const areas = await this.prisma.area.findMany({ select: { name: true, nameKey: true } });
    const withBanned = viewer.role === 'ceo' || viewer.role === 'manager';
    return buildFacets(data.people, data.resolver, this.clock(), new Map(areas.map((a) => [a.nameKey, a.name])), withBanned);
  }

  /** CEO and Manager only (the route says so). Every download is one audit row; the search text is never kept. */
  async export(viewer: ListViewer, q: ListQueryString): Promise<{ filename: string; csv: string }> {
    const format = q.format === undefined || q.format === '' ? 'csv' : q.format;
    if (format !== 'csv') throw new BadRequestException('format is csv');
    const what = q.what === undefined || q.what === '' ? 'all' : q.what;
    if (what !== 'all' && what !== 'filtered') throw new BadRequestException('what is all or filtered');
    const filters = parseFilters(what === 'filtered' ? q : {});
    const data = await this.load(viewer, q);
    const people = sortPeople(what === 'filtered' ? await this.filtered(viewer, q, filters, data) : data.people, filters.sort);
    const chats = await loadLastContact(this.prisma, people.map((p) => ({ type: 'job_seeker' as const, id: p.id })), { chatPeople: await chatPeopleFor(this.prisma, { sub: viewer.id, role: viewer.role }) });
    const lines = new Map(people.map((p) => [p.id, chats.get(contactKey('job_seeker', p.id))?.chat?.text ?? '']));
    const csv = csvOf(people, viewer.role, lines);
    const used = Object.fromEntries(Object.entries(what === 'filtered' ? filters : {}).filter(([k, v]) => k !== 'sort' && (v as string[]).length).map(([k, v]) => [k, (v as string[]).join(',').slice(0, 200)]));
    await this.audit.log({
      actorId: viewer.id,
      action: EXPORT_ACTION,
      entityType: 'list_export',
      entityCode: '/lists/job-seekers',
      after: { what, format, rows: people.length, from: data.range.from, to: data.range.to, searched: what === 'filtered' && this.search(q) !== null, filters: used },
    });
    return { filename: `job-seekers-${this.clock().toISOString().slice(0, 10)}.csv`, csv };
  }

  // ----- helpers ---------------------------------------------------------------------------------------------------

  private int(value: unknown, name: string, fallback: number, max: number): number {
    if (value === undefined || value === '') return fallback;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1) throw new BadRequestException(`${name} must be a positive number`);
    return Math.min(n, max);
  }

  private search(q: ListQueryString): string | null {
    if (q.q === undefined || q.q === '') return null;
    if (typeof q.q !== 'string' || q.q.length > 80) throw new BadRequestException('q is too long');
    return q.q.trim() || null;
  }

  private async filtered(viewer: ListViewer, q: ListQueryString, filters: Filters, data: Loaded): Promise<Person[]> {
    const now = this.clock();
    let found = data.people.filter((p) => passes(p, filters, data.resolver, now));
    const s = this.search(q);
    if (s) {
      // Digits match anywhere only for the CEO; others a whole number or its last 4 (AC-2, as the other lists).
      const phone = phoneSearchWhere(s, { contains: viewer.role === 'ceo' });
      const hits = await this.prisma.jobSeeker.findMany({
        where: { AND: [{ id: { in: found.map((p) => p.id) } }, { OR: [{ name: contains(s) }, { code: contains(s) }, ...(phone ? [phone] : [])] }] },
        select: { id: true },
      });
      const ids = new Set(hits.map((h) => h.id));
      found = found.filter((p) => ids.has(p.id));
    }
    return found;
  }

  /** CEO: all. Manager and Team Lead: their two sections. Call agent: his own people, none in the matchmaker lane. */
  private async scope(viewer: ListViewer, section: unknown): Promise<Scope> {
    if (viewer.role === 'ceo') return { people: {}, vacancies: {} };
    if (viewer.role === 'call_agent') {
      return { people: agentOwnedWheres(viewer.id).seeker, vacancies: {}, nobody: !seesJobSeekerLists(await callLaneOf(this.prisma, viewer.id)) };
    }
    const s = viewer.role === 'manager' ? await this.managerRecords.sectionScope(viewer) : await this.teamLeadRecords.scope(viewer);
    const both = eitherWheres(s.team, s.unassigned);
    const one = section === undefined || section === '' || section === 'all' ? both : parseSection(section) === 'team' ? s.team : s.unassigned;
    return { people: one.seeker, vacancies: both.vacancy };
  }

  private async load(viewer: ListViewer, q: ListQueryString): Promise<Loaded> {
    const firstPrices = await firstPaymentPrices(this.prisma);
    const now = this.clock();
    const range = parseRange(q.from, q.to);
    const [scope, policy, resolver] = await Promise.all([this.scope(viewer, q.section), this.pricing.current(), loadTradeResolver(this.prisma)]);
    const seesBanned = viewer.role === 'ceo' || viewer.role === 'manager';
    // A banned person counts (as "Banned") only for the CEO and the Manager; everyone else never sees them.
    const who: Prisma.JobSeekerWhereInput = seesBanned
      ? { OR: [{ AND: [{ anonymisedAt: null }, NOT_BANNED_SEEKER] }, ONLY_BANNED_SEEKER] }
      : { AND: [{ anonymisedAt: null }, NOT_BANNED_SEEKER] };
    const and: Prisma.JobSeekerWhereInput[] = [who, scope.people];
    if (!isTestSetup()) and.push({ NOT: { code: { startsWith: TEST_SEEKER_CODE_PREFIX } } });
    if (range.gte || range.lt) and.push({ createdAt: { ...(range.gte ? { gte: range.gte } : {}), ...(range.lt ? { lt: range.lt } : {}) } });

    const rows = scope.nobody
      ? []
      : await this.prisma.jobSeeker.findMany({
          where: { AND: and },
          orderBy: { createdAt: 'desc' },
          take: MAX_PEOPLE,
          select: {
            id: true, code: true, name: true, phone: true, whatsappPhone: true, status: true, createdAt: true, minSalary: true, maxSalary: true, salaryPeriod: true,
            locality: true, preferredLocalities: true, preferredAreaKm: true, anywhereInCity: true, pincode: true, travelDistanceKm: true, heardFrom: true, gender: true, dateOfBirth: true, cvStoragePath: true,
            paymentReceivedAt: true, guaranteeStartsAt: true,
            assignedStaff: { select: { id: true, name: true } },
            registeredBy: { select: { id: true, name: true } },
            trades: { select: { trade: true, isPrimary: true } },
            languages: { select: { language: true, speaks: true } },
          },
        });
    if (rows.length >= MAX_PEOPLE) this.log.warn('job-seeker-list: cut at the hard row limit');
    const ids = rows.map((r) => r.id);
    const phones = [...new Set(rows.flatMap((r) => [r.phone, r.whatsappPhone]).filter((p): p is string => !!p).flatMap((p) => mobileLookupValues(p)))];
    const mine = { jobSeekerId: { in: ids } };
    const subject = { subjectType: 'job_seeker', subjectId: { in: ids } };
    const outbound: Prisma.CallRecordWhereInput = { OR: [{ direction: null }, { direction: { not: 'inbound' } }] };
    const callWhere = (extra: Prisma.CallRecordWhereInput): Prisma.CallRecordWhereInput => ({ AND: [subject, { providerStatus: { not: 'failed' } }, extra] });
    const callSelect = { subjectId: true, answered: true, startedAt: true, createdAt: true, staff: { select: { name: true } } } as const;
    const callOrder: Prisma.CallRecordOrderByWithRelationInput[] = [{ subjectId: 'asc' }, { createdAt: 'desc' }];

    const [payments, links, consents, interviews, placements, hits, outCalls, outCounts, inCalls, chats, apps, blocks, proofs, flags, followUps, rejections, withdrawals, vacancyRows] =
      await Promise.all([
        this.prisma.payment.findMany({
          where: { ...mine, type: { in: ['activation', 'reactivation', BALANCE_PAYMENT_TYPE, 'refund'] } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { id: true, jobSeekerId: true, type: true, status: true, amount: true, expectedAmountPaise: true, createdAt: true, confirmedAt: true, paidAt: true, refundsPaymentId: true },
        }),
        this.prisma.publicLink.findMany({
          where: { purpose: { in: ['registration', 'payment_only'] }, ...subject },
          select: { subjectId: true, purpose: true, createdAt: true, openedAt: true, metadata: true, createdByStaffId: true },
        }),
        this.prisma.consent.findMany({ where: { ...subject, granted: true, withdrawnAt: null }, select: { subjectId: true, purpose: true, grantedAt: true, createdAt: true } }),
        this.prisma.interview.findMany({ where: mine, orderBy: { slotStartsAt: 'desc' }, select: { jobSeekerId: true, status: true, slotStartsAt: true, business: { select: { name: true } } } }),
        this.prisma.placement.findMany({ where: { ...mine, status: { notIn: DEAD_PLACEMENTS } }, orderBy: { createdAt: 'desc' }, select: { jobSeekerId: true, status: true, joinedDate: true, joiningDate: true } }),
        this.prisma.jobSeekerHit.findMany({ where: { ...mine, reversedAt: null, supersededAt: null }, select: { jobSeekerId: true, reason: true } }),
        this.prisma.callRecord.findMany({ where: callWhere(outbound), orderBy: callOrder, distinct: ['subjectId'], select: callSelect }),
        this.prisma.callRecord.groupBy({ by: ['subjectId'], where: callWhere(outbound), _count: { _all: true } }),
        this.prisma.callRecord.findMany({ where: callWhere({ direction: 'inbound' }), orderBy: callOrder, distinct: ['subjectId'], select: callSelect }),
        this.prisma.whatsAppConversation.findMany({
          where: { OR: [subject, ...(phones.length ? [{ phone: { in: phones } }] : [])] },
          select: { phone: true, subjectType: true, subjectId: true, status: true, waitingSince: true, lastInboundAt: true, lastOutboundAt: true },
        }),
        this.prisma.customerProfile.findMany({ where: mine, select: { jobSeekerId: true } }),
        this.prisma.contactBlock.findMany({ where: { ...subject, kind: 'do_not_call', liftedAt: null }, select: { subjectId: true } }),
        this.prisma.paymentProof.findMany({ where: subject, select: { subjectId: true } }),
        this.prisma.reviewFlag.findMany({ where: { ...subject, kind: 'bypass_suspected', status: 'open' }, select: { subjectId: true } }),
        this.prisma.followUpTask.findMany({ where: { ...subject, kind: 'refund_check', answer: 'working_at_introduced_business' }, select: { subjectId: true } }),
        this.prisma.refundRejection.findMany({ where: { kind: 'job_seeker', ...mine }, select: { jobSeekerId: true, guaranteeStartedAt: true } }),
        loadStandingWithdrawals(this.prisma, ids),
        this.prisma.vacancy.findMany({
          where: { AND: [{ status: { in: LIVE_VACANCY_STATUSES }, business: { anonymisedAt: null } }, scope.vacancies] },
          orderBy: { createdAt: 'asc' },
          select: { id: true, tradeSkill: true, headcount: true, businessId: true, business: { select: { name: true } } },
        }),
      ]);

    // Vacancies with openings left; a banned business has none.
    const [taken, bans] = await Promise.all([
      this.prisma.placement.groupBy({ by: ['vacancyId'], where: { vacancyId: { in: vacancyRows.map((v) => v.id) }, status: { notIn: DEAD_PLACEMENTS } }, _count: { _all: true } }),
      this.prisma.permanentBan.findMany({ where: { subjectType: 'business', liftedAt: null }, select: { subjectId: true } }),
    ]);
    const takenBy = new Map(taken.map((t) => [t.vacancyId, t._count._all]));
    const banned = new Set(bans.map((b) => b.subjectId));
    const vacancies: OpenVacancy[] = vacancyRows
      .filter((v) => !banned.has(v.businessId))
      .map((v) => ({ tradeSkill: v.tradeSkill, business: v.business.name, left: Math.max(1, v.headcount) - (takenBy.get(v.id) ?? 0) }))
      .filter((v) => v.left > 0);
    const vacanciesByTrade = groupBy(vacancies, (v) => resolver.key(v.tradeSkill));

    // Who sent the links.
    const senderIds = [...new Set(links.map((l) => l.createdByStaffId).filter((x): x is string => !!x))];
    const senders = new Map((await this.prisma.staff.findMany({ where: { id: { in: senderIds } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));

    const paymentsOf = groupBy(payments, (p) => p.jobSeekerId);
    const linksOf = groupBy(links, (l) => l.subjectId);
    const consentsOf = groupBy(consents, (c) => c.subjectId);
    const interviewsOf = groupBy(interviews, (i) => i.jobSeekerId);
    const placementsOf = groupBy(placements, (p) => p.jobSeekerId);
    const hitsOf = groupBy(hits, (h) => h.jobSeekerId);
    const outOf = new Map(outCalls.map((c) => [c.subjectId!, c]));
    const outCountOf = new Map(outCounts.map((c) => [c.subjectId!, c._count._all]));
    const inOf = new Map(inCalls.map((c) => [c.subjectId!, c]));
    const chatsOfId = groupBy(chats, (c) => (c.subjectType === 'job_seeker' ? c.subjectId : null));
    const chatOfPhone = new Map(chats.map((c) => [c.phone, c]));
    const withApp = new Set(apps.map((a) => a.jobSeekerId));
    const doNotCall = new Set(blocks.map((b) => b.subjectId));
    const withProof = new Set(proofs.map((p) => p.subjectId));
    const bypass = new Set(flags.map((f) => f.subjectId));
    const working = new Set(followUps.map((f) => f.subjectId));
    const rejected = new Set(rejections.map((r) => `${r.jobSeekerId}|${r.guaranteeStartedAt?.getTime()}`));

    const people: Person[] = rows.map((r) => {
      const pays = paymentsOf.get(r.id) ?? [];
      // Newest first: his current registration payment.
      const activation = pays.find((p) => (p.type === 'activation' || p.type === 'reactivation') && RECEIVED_STATUSES.includes(p.status) && p.amount > 0) ?? null;
      const total = activation ? paidInTotalPaise(activation, pays) : 0;
      const liveRefunds = pays.filter((p) => p.type === 'refund' && (LIVE_REFUND_STATUSES as readonly string[]).includes(p.status));
      const theirLinks = linksOf.get(r.id) ?? [];
      const registration = theirLinks.filter((l) => l.purpose === 'registration');
      const paying = theirLinks.filter((l) => l.purpose === 'payment_only' || linkTakesPayment(l.metadata));
      const linkState = (list: typeof theirLinks) => {
        const last = latest(list, (l) => l.createdAt);
        if (!last) return null;
        return { sentAt: last.createdAt, openedAt: list.reduce<Date | null>((at, l) => newer(at, l.openedAt), null) };
      };
      const byStaff = latest(theirLinks.filter((l) => l.createdByStaffId), (l) => l.createdAt);
      const given = consentsOf.get(r.id) ?? [];
      const consented = JOB_SEEKER_REQUIRED_CONSENT_PURPOSES.every((purpose) => given.some((c) => c.purpose === purpose));
      const conversations = new Set(chatsOfId.get(r.id) ?? []);
      for (const p of [r.phone, r.whatsappPhone]) {
        if (!p) continue;
        for (const v of mobileLookupValues(p)) {
          const c = chatOfPhone.get(v);
          if (c && (c.subjectType === null || (c.subjectType === 'job_seeker' && c.subjectId === r.id))) conversations.add(c);
        }
      }
      let waitingSince: Date | null = null;
      let lastWroteUs: Date | null = null;
      let lastWeWrote: Date | null = null;
      for (const c of conversations) {
        if (c.status === 'open' && c.waitingSince && (!waitingSince || c.waitingSince < waitingSince)) waitingSince = c.waitingSince;
        lastWroteUs = newer(lastWroteUs, c.lastInboundAt);
        lastWeWrote = newer(lastWeWrote, c.lastOutboundAt);
      }
      const theirPlacements = placementsOf.get(r.id) ?? [];
      const joined = theirPlacements.find((p) => p.joinedDate) ?? null;
      const selected = theirPlacements.find((p) => SELECTED_OR_WORKING_PLACEMENT.includes(p.status)) ?? null;
      const theirHits = hitsOf.get(r.id) ?? [];
      const running = activation !== null && r.guaranteeStartsAt !== null && !NO_CLOCK_STATUSES.includes(r.status);
      let refundable: Person['refundable'] = null;
      if (running) {
        const from = new Date(refundGuaranteeDeadline(r.guaranteeStartsAt!, policy.jobSeekerGuaranteeDays).getTime() + 1);
        const withdrawnAt = withdrawals.get(r.id);
        const paidAt = r.paymentReceivedAt;
        const result = evaluateJobSeekerRefundEligibility(
          {
            code: r.code,
            paymentReceivedAt: paidAt,
            guaranteeStartsAt: r.guaranteeStartsAt,
            status: r.status,
            hasOfferRejectedHit: theirHits.some((h) => REFUND_ENDING_HITS.includes(h.reason)),
            hasExistingRefund:
              liveRefunds.some((p) => isCurrentGuaranteeRefund(p, { latestPaidActivationId: activation!.id, paymentReceivedAt: paidAt })) || rejected.has(`${r.id}|${paidAt?.getTime()}`),
            activationPaymentPaise: total,
            guaranteeDays: policy.jobSeekerGuaranteeDays,
            hasWithdrawnEssentialConsent: Boolean(withdrawnAt && paidAt && withdrawnAt >= paidAt),
            hasOpenBypassFlag: bypass.has(r.id),
            hasWorkingAtIntroducedBusinessFollowUp: working.has(r.id),
          },
          // As the window closes: would this person get the money back?
          from > now ? from : now,
        );
        if (result.eligible) refundable = { amountPaise: result.amountPaise, from };
      }
      const trades = [...r.trades].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)).map((t) => t.trade);
      const theirVacancies = [...new Set(trades.map((t) => resolver.key(t)))].flatMap((k) => vacanciesByTrade.get(k) ?? []);
      const first = theirVacancies[0];
      const out = outOf.get(r.id);
      const incoming = inOf.get(r.id);
      return {
        id: r.id,
        code: r.code,
        name: r.name,
        phone: r.phone,
        whatsappPhone: r.whatsappPhone,
        status: r.status,
        createdAt: r.createdAt,
        activeSince: r.guaranteeStartsAt,
        trades,
        salaryMinPaise: r.minSalary,
        salaryMaxPaise: r.maxSalary,
        salaryPeriod: r.salaryPeriod,
        monthlyMinPaise: r.salaryPeriod === 'daily' ? r.minSalary * policy.salaryDaysPerMonth : r.minSalary,
        area: r.locality,
        preferredAreas: r.preferredLocalities,
        preferredAreaKm: areaKmByName(r.preferredAreaKm, r.preferredLocalities),
        anywhereInCity: r.anywhereInCity,
        pincode: r.pincode,
        travelKm: r.travelDistanceKm,
        heardFrom: r.heardFrom,
        languages: r.languages.filter((l) => l.speaks).map((l) => l.language),
        gender: r.gender,
        age: r.dateOfBirth ? Math.floor((now.getTime() - r.dateOfBirth.getTime()) / (365.25 * 86_400_000)) : null,
        hasApp: withApp.has(r.id),
        doNotCall: doNotCall.has(r.id),
        hasCv: r.cvStoragePath !== null,
        handledBy: r.assignedStaff ?? r.registeredBy,
        registeredBy: r.registeredBy?.name ?? null,
        consentDoneAt: consented ? given.reduce<Date | null>((at, c) => newer(at, c.grantedAt ?? c.createdAt), null) : null,
        consentLink: linkState(registration),
        paymentLink: linkState(paying),
        lastLinkByStaff: byStaff ? { at: byStaff.createdAt, by: senders.get(byStaff.createdByStaffId!) ?? '' } : null,
        saysPaid: withProof.has(r.id),
        paid: activation
          ? { kind: seekerPaymentKind(activation, firstPrices) === 'first_part' ? 'first_part' : 'full', at: activation.confirmedAt ?? activation.paidAt, amountPaise: activation.amount, balancePaise: total - activation.amount }
          : null,
        refunds: liveRefunds.map((p) => ({ paidOut: RECEIVED_STATUSES.includes(p.status), amountPaise: p.amount })),
        refundable,
        daysLeft: running ? daysLeft(r.guaranteeStartsAt!, policy.jobSeekerGuaranteeDays, now) : null,
        hits: theirHits.length,
        interviews: (interviewsOf.get(r.id) ?? []).map((i) => ({ at: i.slotStartsAt, status: i.status, business: i.business.name })),
        placement: joined || selected ? { selected: selected !== null, joinedAt: joined?.joinedDate ?? null, joiningDate: (selected ?? joined)?.joiningDate ?? null } : null,
        vacancies: { count: theirVacancies.length, first: first ? { trade: first.tradeSkill, business: first.business, needs: first.left } : null },
        waitingSince,
        lastOutCall: out ? { at: out.startedAt ?? out.createdAt, answered: out.answered, by: out.staff?.name ?? null } : null,
        outCalls: outCountOf.get(r.id) ?? 0,
        lastInCall: incoming ? { at: incoming.startedAt ?? incoming.createdAt, answered: incoming.answered } : null,
        lastWroteUs,
        lastWeWrote,
      };
    });
    return { people, resolver, vacancies, maxHits: policy.maxHits, truncated: rows.length >= MAX_PEOPLE, range: { from: range.from, to: range.to } };
  }
}

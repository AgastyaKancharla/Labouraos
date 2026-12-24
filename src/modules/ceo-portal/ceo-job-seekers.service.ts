import { attachLastContact } from '../../common/last-contact/last-contact';
import { staffPartlyVerifiedOf } from '../aadhaar-qr/aadhaar-review';
import { paidInTotalPaise } from '../../common/money/two-part-fee';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PAID_WAITING_ID, PAID_WAITING_ID_LABEL } from '../job-seeker/job-seeker.status';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { IdService } from '../../common/id/id.service';
import { PricingService } from '../pricing/pricing.service';
import { legalStatusOf } from '../legal/legal-status';
import { REFUND_FORFEITING_HIT_REASONS } from '../job-seeker/job-seeker-refund-guards';
import {
  DAY_MS,
  Paged,
  PageRequest,
  DateRange,
  PAYOUT_DUE_STATUSES,
  RECEIVED_STATUSES,
  RefundBucket,
  contains,
  dateFilter,
  daysLeft,
  istStartOfMonth,
  refundBucket,
  sumPaise,
} from './ceo-common';
import { jobSeekerAreaFacets, jobSeekerAreaWhere } from '../area/area-filter';
import { phoneSearchWhere } from '../../common/phone/indian-mobile';
import { isTestSetup } from '../../common/customer-auth/customer-otp-test-mode';
import { jobSeekerNameCorrected } from './audit-history';
import { CLOCK_RUNNING, NO_CLOCK_STATUSES, soonestFirstPages } from './job-seeker-clock';
import { BANNED_STATUS, NOT_BANNED_SEEKER, ONLY_BANNED_SEEKER } from '../../common/banned/not-banned';
import { liveBanInfoOf } from '../../common/banned/ban-info';
import { JOB_SEEKER_CONSENT_PURPOSES, JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';

/** Statuses of a job seeker who registered but has not paid yet. */
export const NOT_PAID_STATUSES = ['lead', 'consented', 'pending_activation'];
/** Statuses that end the job seeker's journey (no more matching). A permanently banned person is ended too (23 Dec 2026). */
export const ENDED_STATUSES = ['placed', 'deactivated', 'closed', BANNED_STATUS];
/** An interview row that counts as an offer made to him (anything but a cancelled booking). */
/** Placement statuses of someone already selected or working (not in the pool to match). */
export const SELECTED_OR_WORKING_PLACEMENT = ['awaiting_payment', 'confirmed', 'active'];
/**
 * "Active in pool" (CEO check 5 Dec 2026): active job seekers who are not already selected or
 * working through Laboura (a live placement), whatever their status says.
 */
export const IN_POOL = { status: 'active', placements: { none: { status: { in: SELECTED_OR_WORKING_PLACEMENT } } } } satisfies Prisma.JobSeekerWhereInput;

/** A job seeker who really paid: a received ₹499 (activation or re-activation) payment row (C2-34). */
export const PAID_SEEKER = {
  payments: { some: { type: { in: ['activation', 'reactivation'] }, status: { in: RECEIVED_STATUSES } } },
} satisfies Prisma.JobSeekerWhereInput;

/** TEST records carry a T before the number (JS-T0004). */
export const TEST_SEEKER_CODE_PREFIX = 'JS-T';

/**
 * The pool (CEO check 5 Dec 2026, phase 2): paid (a received ₹499 row, not only a status) AND
 * active AND not already selected or working. On the live site TEST records (JS-T…) are left out;
 * on the test site they stay, under the same definition (a TEST person "Not paid yet" is not in it).
 * Spread into a where: uses only the keys status, placements, payments and NOT.
 */
export function inPool(env: NodeJS.ProcessEnv = process.env) {
  return {
    ...IN_POOL,
    ...PAID_SEEKER,
    ...(isTestSetup(env) ? {} : { NOT: { code: { startsWith: TEST_SEEKER_CODE_PREFIX } } }),
  } satisfies Prisma.JobSeekerWhereInput;
}

export const OFFER_STATUSES = ['offered', 'confirmed', 'declined', 'no_reply', 'completed', 'no_show', 'no_result'];

export interface JobSeekerListQuery {
  range: Partial<DateRange>;
  page: PageRequest;
  search?: string;
  status?: string;
  trade?: string;
  kyc?: string;
  sort?: string;
  /** Owner, 21 Dec 2026: area names; a person matches by his home area OR any preferred work area (area-filter.ts). */
  areas?: string[];
  /** Manager portal: only these job seekers (record-scope.ts). The CEO passes none. */
  scope?: Prisma.JobSeekerWhereInput;
  /** 'paid': the date range is when they paid, not when they registered (T-Home "Paid" number). */
  dateField?: string;
  /**
   * 23 Dec 2026: the viewer may use the "Banned" chip (`status=banned`: ONLY the banned people, with their ban). The CEO
   * and the Manager pass true; nobody else does, and for them `status=banned` finds no one. Without the chip a
   * banned person is in no list at all (`common/banned/not-banned.ts`).
   */
  includeBanned?: boolean;
  /** The CEO's own list only: digits match anywhere in the phone (he sees full numbers; AC-2). Never for Managers or Team Leads. */
  phoneContains?: boolean;
  /** Standard row (23 Dec 2026): whose chats the viewer may read in the "last chat" line; absent = every chat (CEO). */
  chatPeople?: string[] | null;
}

export interface JobSeekerRow {
  id: string;
  /** CEO check 5 Dec 2026: his refund is approved (status "refunded") but Finance has not paid it yet. */
  refundBeingPaid?: boolean;
  code: string;
  name: string;
  phone: string;
  trade: string | null;
  salaryMinPaise: number;
  salaryMaxPaise: number;
  salaryPeriod: string | null;
  status: string;
  hits: number;
  maxHits: number;
  kyc: 'verified' | 'pending' | 'failed' | 'none';
  paidAt: string | null;
  /** Rev 211: when his 30 days started (paid and ID passed). */
  guaranteeStartsAt: string | null;
  guaranteeDaysLeft: number | null;
  /** Rev 211: "Paid, waiting for ID" while he is paid and the ID check has not passed. */
  stage: string | null;
  registeredAt: string;
  registeredBy: string | null;
  locality: string | null;
  pincode: string | null;
  /** The "Banned" chip's rows only: the live ban's category and date, and whether the profile was already removed. */
  ban?: { category: string; bannedAt: string; profileRemoved: boolean } | null;
}

export interface JobSeekerListSummary {
  activeInPool: number;
  registeredNotPaid: number;
  waitingOnKyc: number;
  withinFiveDaysOfRefund: number;
  atTwoOfThreeHits: number;
  deactivatedThisMonth: number;
  /** Rev 211: paid, waiting for the ID check (not active, no clock). */
  paidWaitingForId: number;
  /** 23 Dec 2026: the "Banned (N)" chip. Counted for the CEO and the Manager only (0 for everyone else). */
  banned: number;
}

export interface NearRefundRow {
  kind: 'job_seeker' | 'business';
  id: string;
  code: string;
  name: string;
  phone: string | null;
  trade: string | null;
  daysLeft: number;
  bucket: RefundBucket;
  standing: { offers: number; declined: number; interviewsUpcoming: number; replacementsOffered: number; replacementsRejected: number };
  agent: { id: string; name: string } | null;
  atStakePaise: number;
  /** Open the record: job seeker id, or the placement for a business refund. */
  recordId: string;
  businessName: string | null;
}

@Injectable()
export class CeoJobSeekersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly audit: AuditService,
    private readonly ids: IdService,
  ) {}

  private kycOf(verifications: { status: string }[]): JobSeekerRow['kyc'] {
    if (verifications.some((v) => v.status === 'verified')) return 'verified';
    const latest = verifications[0];
    if (!latest) return 'none';
    return latest.status === 'failed' ? 'failed' : 'pending';
  }

  private listWhere(
    query: JobSeekerListQuery,
    tiles: { maxHits: number; deactivatedThisMonthIds?: string[] },
    areaWhere?: Prisma.JobSeekerWhereInput,
  ): Prisma.JobSeekerWhereInput {
    // 23 Dec 2026: the "Banned" chip shows only banned people (and keeps the ones whose profile was removed, as a
    // name-less row); every other view leaves them out.
    const bannedOnly = query.status === 'banned' && query.includeBanned === true;
    const and: Prisma.JobSeekerWhereInput[] = bannedOnly ? [ONLY_BANNED_SEEKER] : [{ anonymisedAt: null }, NOT_BANNED_SEEKER];
    if (query.scope) and.push(query.scope);
    const created = dateFilter(query.range);
    if (created) and.push(query.dateField === 'paid' ? { paymentReceivedAt: created } : { createdAt: created });
    if (query.search) {
      const s = query.search;
      const phoneMatch = phoneSearchWhere(s, { contains: query.phoneContains === true });
      and.push({
        OR: [
          { name: contains(s) },
          { code: contains(s) },
          ...(phoneMatch ? [phoneMatch] : []),
        ],
      });
    }
    switch (query.status) {
      case 'active':
        and.push({ status: 'active' });
        break;
      case 'not_paid':
        and.push({ status: { in: NOT_PAID_STATUSES } });
        break;
      case 'placed':
        and.push({ status: 'placed' });
        break;
      case 'deactivated':
        and.push({ status: 'deactivated' });
        break;
      case 'paused':
        and.push({ status: 'paused' });
        break;
      case 'closed':
        and.push({ status: 'closed' });
        break;
      case 'refunded':
        and.push({ status: 'refunded' });
        break;
      // Rev 211: "Paid, waiting for ID".
      case 'paid_waiting_id':
        and.push({ status: PAID_WAITING_ID });
        break;
      // The tiles' own rows (clicking a tile sets its filter; same rules as summary()).
      case 'waiting_kyc':
        and.push({ status: { notIn: [...ENDED_STATUSES, 'lead'] }, identityVerifications: { none: { status: 'verified' } } });
        break;
      case 'two_hits':
        and.push({ status: { notIn: ENDED_STATUSES }, hitCount: Math.max(0, tiles.maxHits - 1) });
        break;
      case 'deactivated_this_month':
        and.push({ id: { in: tiles.deactivatedThisMonthIds ?? [] } });
        break;
      // The banned chip: handled above (only for the CEO and the Manager); for anyone else it finds no one.
      case 'banned':
        if (!bannedOnly) and.push({ id: { in: [] } });
        break;
      default:
        break;
    }
    if (query.trade) and.push({ trades: { some: { trade: { equals: query.trade, mode: 'insensitive' } } } });
    if (areaWhere) and.push(areaWhere);
    if (query.kyc === 'verified') and.push({ identityVerifications: { some: { status: 'verified' } } });
    if (query.kyc === 'pending') and.push({ identityVerifications: { none: { status: 'verified' } } });
    return { AND: and };
  }

  async list(query: JobSeekerListQuery, now: Date = new Date()): Promise<Paged<JobSeekerRow, JobSeekerListSummary> & { trades: string[] }> {
    const policy = await this.pricing.current();
    const deactivatedThisMonthIds =
      query.status === 'deactivated_this_month'
        ? (
            await this.prisma.statusHistory.findMany({
              where: { subjectType: 'job_seeker', toStatus: 'deactivated', changedAt: { gte: istStartOfMonth(now), lte: now } },
              select: { subjectId: true },
            })
          ).map((h) => h.subjectId)
        : undefined;
    const where = this.listWhere(query, { maxHits: policy.maxHits, deactivatedThisMonthIds }, await jobSeekerAreaWhere(this.prisma, query.areas));
    const orderBy: Prisma.JobSeekerOrderByWithRelationInput[] =
      query.sort === 'latest'
        ? [{ paymentReceivedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }]
        : query.sort === 'newest'
          ? [{ createdAt: 'desc' }]
          : [{ paymentReceivedAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }];
    // "Soonest first": this page's people, running clocks first (soonest deadline), then no clock (NB-06).
    const pageIds = query.sort === 'latest' || query.sort === 'newest' ? null : await this.soonestFirstIds(where, query.page);

    const [total, seekers, summary, trades] = await Promise.all([
      this.prisma.jobSeeker.count({ where }),
      this.prisma.jobSeeker.findMany({
        where: pageIds ? { id: { in: pageIds } } : where,
        orderBy,
        skip: pageIds ? 0 : query.page.skip,
        take: query.page.pageSize,
        include: {
          trades: { select: { trade: true, isPrimary: true } },
          identityVerifications: { select: { status: true }, orderBy: { createdAt: 'desc' } },
          registeredBy: { select: { name: true } },
          payments: { where: { type: 'refund', status: { in: PAYOUT_DUE_STATUSES } }, select: { id: true }, take: 1 },
          // The hits that count now, counted like the profile's "Hits 1 of 3" (not reversed, not from an
          // earlier guarantee), so the list and the profile never disagree (Team Lead browser test B5, 5 Dec).
          _count: { select: { hits: { where: { reversedAt: null, supersededAt: null } } } },
        },
      }),
      this.summary(now, policy.jobSeekerGuaranteeDays, policy.maxHits, query.scope, query.includeBanned === true),
      this.prisma.trade.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { name: true } }),
    ]);

    const ordered = pageIds ? [...seekers].sort((a, b) => pageIds.indexOf(a.id) - pageIds.indexOf(b.id)) : seekers;
    // The "Banned" chip's rows carry the ban's category and date (and whether the profile was already removed).
    const bans = query.status === 'banned' && query.includeBanned === true ? await liveBanInfoOf(this.prisma, ordered.map((s) => s.id)) : null;
    const rows: JobSeekerRow[] = ordered.map((s) => {
      // Rev 211: the 30 days count from guaranteeStartsAt (paid AND ID passed); none once ended, refunded or banned.
      const counting = s.guaranteeStartsAt && !NO_CLOCK_STATUSES.includes(s.status);
      return {
        id: s.id,
        code: s.code,
        name: s.name,
        phone: s.phone,
        trade: s.trades.find((t) => t.isPrimary)?.trade ?? s.trades[0]?.trade ?? null,
        salaryMinPaise: s.minSalary,
        salaryMaxPaise: s.maxSalary,
        salaryPeriod: s.salaryPeriod,
        status: s.status,
        refundBeingPaid: s.status === 'refunded' && (s.payments ?? []).length > 0,
        hits: s._count.hits,
        maxHits: policy.maxHits,
        kyc: this.kycOf(s.identityVerifications),
        paidAt: s.paymentReceivedAt?.toISOString() ?? null,
        guaranteeStartsAt: s.guaranteeStartsAt?.toISOString() ?? null,
        guaranteeDaysLeft: counting ? daysLeft(s.guaranteeStartsAt as Date, policy.jobSeekerGuaranteeDays, now) : null,
        /** "Paid, waiting for ID" (rev 211). */
        stage: s.status === PAID_WAITING_ID ? PAID_WAITING_ID_LABEL : null,
        registeredAt: s.createdAt.toISOString(),
        registeredBy: s.registeredBy?.name ?? null,
        locality: s.locality,
        // Owner, 20 Dec 2026 (cards): the PIN beside the area.
        pincode: s.pincode,
        ...(bans ? { ban: { category: bans.get(s.id)?.category ?? 'unknown', bannedAt: (bans.get(s.id)?.bannedAt ?? s.createdAt).toISOString(), profileRemoved: s.anonymisedAt !== null } } : {}),
      };
    });
    // Standard row: the last call and the last chat line of each person (words and times only).
    const withContact = await attachLastContact(this.prisma, rows, (r) => ({ type: 'job_seeker', id: r.id }), { chatPeople: query.chatPeople });
    return { rows: withContact, total, page: query.page.page, pageSize: query.page.pageSize, summary, trades: trades.map((t) => t.name) };
  }

  /** The area picker of the list (owner, 21 Dec 2026): home and preferred work areas, with counts, of the people `scope` allows. */
  areaFacets(scope?: Prisma.JobSeekerWhereInput) {
    return jobSeekerAreaFacets(this.prisma, scope ?? {});
  }

  /** The ids of one "Soonest first" page: running clocks by deadline, then everyone else, newest first. */
  private async soonestFirstIds(where: Prisma.JobSeekerWhereInput, page: PageRequest): Promise<string[]> {
    const clockWhere: Prisma.JobSeekerWhereInput = { AND: [where, CLOCK_RUNNING] };
    const restWhere: Prisma.JobSeekerWhereInput = { AND: [where, { NOT: CLOCK_RUNNING }] };
    const counting = await this.prisma.jobSeeker.count({ where: clockWhere });
    const parts = soonestFirstPages(counting, page.skip, page.pageSize);
    const [first, rest] = await Promise.all([
      parts.counting.take
        ? this.prisma.jobSeeker.findMany({ where: clockWhere, orderBy: [{ guaranteeStartsAt: 'asc' }, { createdAt: 'desc' }], skip: parts.counting.skip, take: parts.counting.take, select: { id: true } })
        : Promise.resolve([]),
      parts.rest.take
        ? this.prisma.jobSeeker.findMany({ where: restWhere, orderBy: [{ createdAt: 'desc' }], skip: parts.rest.skip, take: parts.rest.take, select: { id: true } })
        : Promise.resolve([]),
    ]);
    return [...first, ...rest].map((r) => r.id);
  }

  /** The six tiles on the Job Seekers list ("right now", not filtered). */
  async summary(now: Date, guaranteeDays: number, maxHits: number, scope?: Prisma.JobSeekerWhereInput, includeBanned = false): Promise<JobSeekerListSummary> {
    // 23 Dec 2026: a banned person is in no tile.
    const base: Prisma.JobSeekerWhereInput = scope ? { anonymisedAt: null, AND: [NOT_BANNED_SEEKER, scope] } : { anonymisedAt: null, AND: [NOT_BANNED_SEEKER] };
    const fiveDayStart = new Date(now.getTime() - (guaranteeDays - 5) * DAY_MS);
    const guaranteeStart = new Date(now.getTime() - guaranteeDays * DAY_MS);
    const [activeInPool, registeredNotPaid, waitingOnKyc, withinFiveDaysOfRefund, atTwoOfThreeHits, deactivatedThisMonth, paidWaitingForId, banned] =
      await Promise.all([
        this.prisma.jobSeeker.count({ where: { ...base, ...inPool() } }),
        this.prisma.jobSeeker.count({ where: { ...base, status: { in: NOT_PAID_STATUSES } } }),
        this.prisma.jobSeeker.count({
          where: {
            ...base,
            status: { notIn: [...ENDED_STATUSES, 'lead'] },
            identityVerifications: { none: { status: 'verified' } },
          },
        }),
        this.prisma.jobSeeker.count({
          where: {
            ...base,
            status: { notIn: ENDED_STATUSES },
            guaranteeStartsAt: { gt: guaranteeStart, lte: fiveDayStart },
          },
        }),
        this.prisma.jobSeeker.count({ where: { ...base, status: { notIn: ENDED_STATUSES }, hitCount: Math.max(0, maxHits - 1) } }),
        this.prisma.statusHistory
          .findMany({
            where: { subjectType: 'job_seeker', toStatus: 'deactivated', changedAt: { gte: istStartOfMonth(now), lte: now } },
            select: { subjectId: true },
          })
          .then((rows) => this.prisma.jobSeeker.count({ where: { AND: [{ id: { in: rows.map((r) => r.subjectId) } }, NOT_BANNED_SEEKER, ...(scope ? [scope] : [])] } })),
        this.prisma.jobSeeker.count({ where: { ...base, status: PAID_WAITING_ID } }),
        // The chip's number: everyone banned in the viewer's scope, also those whose profile was removed.
        includeBanned ? this.prisma.jobSeeker.count({ where: scope ? { AND: [ONLY_BANNED_SEEKER, scope] } : ONLY_BANNED_SEEKER }) : Promise.resolve(0),
      ]);
    return { activeInPool, registeredNotPaid, waitingOnKyc, withinFiveDaysOfRefund, atTwoOfThreeHits, deactivatedThisMonth, paidWaitingForId, banned };
  }

  /** Everything the CEO's job seeker page shows, with its history. */
  /** Which terms version the job seeker accepted and whether a newer one waits (legalStatusOf). Never blocks the profile. */
  private async termsOf(jobSeekerId: string): Promise<{ needsReconsent: boolean; acceptedVersion: string | null; currentVersion: string } | null> {
    try {
      const status = await legalStatusOf(this.prisma, 'job_seeker', jobSeekerId);
      return { needsReconsent: status.needsReconsent, acceptedVersion: status.acceptedVersion, currentVersion: status.currentVersion };
    } catch {
      return null;
    }
  }

  /**
   * The registration steps of a job seeker, as the CEO's profile shows them on the right ("Registration"):
   * phone OTP, consent X of Y, selfie, ID check, payment. One source for the CEO, Manager and Team Lead
   * profile (detail) and the call agent's panel (registrationStatus, owner 18 Dec 2026). No amount here.
   */
  private async registrationOf(seeker: RegistrationSeeker, consents: ConsentRow[]) {
    // 17 Nov: "Consent X of Y" — Y is every required item he is asked for (not only those recorded), X the
    // ones given and not withdrawn. Rows from two links or a re-grant are one item each (the latest).
    const grantedPurposes = new Set(
      consents.filter((c) => c.granted && !c.withdrawnAt && (JOB_SEEKER_REQUIRED_CONSENT_PURPOSES as readonly string[]).includes(c.purpose)).map((c) => c.purpose),
    );
    const askedPurposes = new Set<string>(JOB_SEEKER_REQUIRED_CONSENT_PURPOSES);
    const consentAt = consents.filter((c) => c.grantedAt).map((c) => c.grantedAt as Date).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    const verified = seeker.identityVerifications.find((v) => v.status === 'verified') ?? null;
    return {
      phoneVerified: seeker.phoneVerified,
      consentsGranted: grantedPurposes.size,
      consentsAsked: askedPurposes.size,
      consentAt: consentAt?.toISOString() ?? null,
      selfieAt: seeker.photoTakenAt?.toISOString() ?? null,
      // The picture itself comes from GET .../job-seekers/:id/selfie (a short-lived private link).
      hasSelfie: Boolean(seeker.photoStoragePath),
      idCheck: verified
        ? { method: verified.method, last4: verified.last4, adult: verified.isAdult, nameMatches: verified.nameMatches, at: verified.verifiedAt?.toISOString() ?? null }
        : seeker.identityVerifications[0]
          ? {
            method: seeker.identityVerifications[0].method,
            status: seeker.identityVerifications[0].status,
            failureReason: seeker.identityVerifications[0].failureReason,
            // 4 Dec 2026 (design §3): a genuine Aadhaar whose name differs, with why (CEO, and the
            // Manager and Team Lead through their own scoped routes).
            partlyVerified: seeker.identityVerifications[0].status === 'pending' ? await staffPartlyVerifiedOf(this.prisma, seeker) : null,
          }
          : null,
      paymentAt: seeker.paymentReceivedAt?.toISOString() ?? null,
    };
  }

  /**
   * Owner, 18 Dec 2026: "like how the Registration status is shown in CEO, same in Agent console." The
   * same steps as the CEO's "Registration" card, with nothing else of the profile: no payment, refund,
   * amount, salary floor or history. The caller checks who may open the record (call agent: CallWorkService).
   */
  async registrationStatus(id: string, now: Date = new Date()) {
    const seeker = await this.prisma.jobSeeker.findFirst({
      where: { OR: [{ id }, { code: id }] },
      include: { identityVerifications: { orderBy: { createdAt: 'desc' } } },
    });
    if (!seeker) throw new NotFoundException(`Job seeker '${id}' not found`);
    const [policy, consents] = await Promise.all([
      this.pricing.current(),
      this.prisma.consent.findMany({ where: { subjectType: 'job_seeker', subjectId: seeker.id }, orderBy: { createdAt: 'asc' } }),
    ]);
    return {
      id: seeker.id,
      code: seeker.code,
      name: seeker.name,
      status: seeker.status,
      guarantee: guaranteeOf(seeker, policy.jobSeekerGuaranteeDays, now),
      consents: consentItems(consents),
      registration: await this.registrationOf(seeker, consents),
    };
  }

  async detail(id: string, now: Date = new Date()) {
    const policy = await this.pricing.current();
    const seeker = await this.prisma.jobSeeker.findFirst({
      where: { OR: [{ id }, { code: id }] },
      include: {
        trades: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
        languages: true,
        identityVerifications: { orderBy: { createdAt: 'desc' } },
        referredBy: { select: { id: true, code: true, name: true } },
        registeredBy: { select: { id: true, name: true, code: true } },
        hits: { orderBy: { recordedAt: 'desc' }, include: { reversedByStaff: { select: { name: true } } } },
        payments: { orderBy: { createdAt: 'desc' } },
        interviews: {
          orderBy: { offerSentAt: 'desc' },
          include: {
            business: { select: { id: true, code: true, name: true, locality: true } },
            vacancy: true,
            // 4 Dec 2026: "Rescheduled to <time>".
            rescheduledTo: { select: { code: true, slotStartsAt: true } },
          },
        },
        placements: { orderBy: { createdAt: 'desc' }, include: { business: { select: { id: true, name: true, code: true } } } },
      },
    });
    if (!seeker) throw new NotFoundException(`Job seeker '${id}' not found`);

    const [consents, calls, messages, history, nameEdits] = await Promise.all([
      this.prisma.consent.findMany({ where: { subjectType: 'job_seeker', subjectId: seeker.id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.callRecord.findMany({
        where: { subjectType: 'job_seeker', subjectId: seeker.id },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { staff: { select: { name: true } } },
      }),
      this.prisma.messageLog.findMany({ where: { subjectType: 'job_seeker', subjectId: seeker.id }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.statusHistory.findMany({
        where: { subjectType: 'job_seeker', subjectId: seeker.id },
        orderBy: { changedAt: 'desc' },
        take: 50,
        include: { changedByStaff: { select: { name: true } } },
      }),
      // C2-19: a name correction is in the audit trail (who, when, why — never the names).
      this.prisma.auditLog.findMany({
        where: { entityType: 'job_seeker', entityCode: seeker.code, action: 'job_seeker.update', changedFields: { has: 'name' } },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { action: true, before: true, after: true, reason: true, changedFields: true, createdAt: true, actor: { select: { name: true } } },
      }),
    ]);

    const activation = seeker.payments.find((p) => (p.type === 'activation' || p.type === 'reactivation') && RECEIVED_STATUSES.includes(p.status));
    const refunds = seeker.payments.filter((p) => p.type === 'refund' && !['failed', 'rejected', 'reversed'].includes(p.status));
    // Offers made in this ₹499's cycle (since he paid; offers only come once his 30 days run).
    const sinceGuarantee = seeker.paymentReceivedAt ?? new Date(0);
    const offers = seeker.interviews.filter((i) => OFFER_STATUSES.includes(i.status) && i.offerSentAt >= sinceGuarantee);
    const activeHits = seeker.hits.filter((h) => !h.reversedAt && !h.supersededAt);

    type Event = { at: string; kind: string; text: string; by: string | null; detail?: string | null };
    const events: Event[] = [];
    events.push({ at: seeker.createdAt.toISOString(), kind: 'registered', text: 'registered', by: seeker.registeredBy?.name ?? null, detail: seeker.heardFrom });
    for (const c of calls) {
      events.push({
        at: (c.startedAt ?? c.createdAt).toISOString(),
        kind: c.answered ? 'call_answered' : 'call_missed',
        text: c.purpose ?? 'general',
        by: c.staff?.name ?? null,
        detail: c.durationSec ? `${Math.max(1, Math.round(c.durationSec / 60))} min` : c.agentOutcome,
      });
    }
    for (const m of messages) {
      events.push({ at: (m.sentAt ?? m.createdAt).toISOString(), kind: `message_${m.channel}`, text: m.template, by: null, detail: m.status });
    }
    for (const h of seeker.hits) {
      events.push({ at: h.recordedAt.toISOString(), kind: 'hit', text: h.reason, by: null, detail: h.note });
      if (h.reversedAt) events.push({ at: h.reversedAt.toISOString(), kind: 'hit_reversed', text: h.reason, by: h.reversedByStaff?.name ?? null, detail: h.reversalReason });
    }
    for (const p of seeker.payments) {
      events.push({ at: (p.confirmedAt ?? p.paidAt ?? p.createdAt).toISOString(), kind: `payment_${p.type}`, text: p.status, by: null, detail: p.code });
    }
    for (const i of seeker.interviews) {
      events.push({ at: i.offerSentAt.toISOString(), kind: 'offer', text: i.status, by: null, detail: i.business.name });
    }
    for (const s of history) {
      events.push({ at: s.changedAt.toISOString(), kind: 'status', text: s.toStatus, by: s.changedByStaff?.name ?? null, detail: s.reason });
    }
    for (const a of nameEdits ?? []) {
      const row = jobSeekerNameCorrected(a);
      if (row) events.push(row);
    }
    events.sort((a, b) => b.at.localeCompare(a.at));

    const hitInterviewIds = new Map(seeker.hits.filter((h) => h.interviewId).map((h) => [h.interviewId as string, h]));
    type Activity = { at: string; business: string | null; businessId: string | null; what: string; status: string; hit: boolean; hitId: string | null; rescheduledTo?: string | null; cancelReason?: string | null };
    const activity: Activity[] = [
      ...seeker.interviews.map((i) => {
        const hit = hitInterviewIds.get(i.id);
        return {
          at: i.offerSentAt.toISOString(),
          business: [i.business.name, i.business.locality].filter(Boolean).join(' · '),
          businessId: i.business.id,
          what: i.vacancy.tradeSkill,
          status: i.status,
          hit: Boolean(hit && !hit.reversedAt && !hit.supersededAt),
          hitId: hit?.id ?? null,
          rescheduledTo: i.rescheduledTo ? i.rescheduledTo.slotStartsAt.toISOString() : null,
          cancelReason: i.cancelReason,
        };
      }),
      ...seeker.hits
        .filter((h) => !h.interviewId)
        .map((h) => ({ at: h.recordedAt.toISOString(), business: null, businessId: null, what: h.reason, status: h.reversedAt ? 'reversed' : 'hit', hit: !h.reversedAt && !h.supersededAt, hitId: h.id })),
    ].sort((a, b) => b.at.localeCompare(a.at));

    return {
      id: seeker.id,
      code: seeker.code,
      name: seeker.name,
      phone: seeker.phone,
      whatsappPhone: seeker.whatsappPhone,
      status: seeker.status,
      refundBeingPaid: seeker.status === 'refunded' && refunds.some((r) => PAYOUT_DUE_STATUSES.includes(r.status)),
      // 4 Dec 2026: on older terms? The profile offers "Send terms link" (Team Lead, Manager, CEO).
      terms: await this.termsOf(seeker.id),
      createdAt: seeker.createdAt.toISOString(),
      guarantee: { ...guaranteeOf(seeker, policy.jobSeekerGuaranteeDays, now), floorPaise: seeker.guaranteeFloorPaise },
      hits: { count: activeHits.length, max: policy.maxHits },
      offersMade: offers.length,
      interviews: seeker.interviews.filter((i) => ['confirmed', 'completed', 'no_show', 'no_result'].includes(i.status)).length,
      activation: activation
        ? { amountPaise: activation.amount, at: (activation.confirmedAt ?? activation.paidAt ?? activation.createdAt).toISOString(), utr: activation.bankUtr ?? activation.upiReference ?? null, confirmedBy: activation.confirmedBy }
        : null,
      refunds: refunds.map((r) => ({ id: r.id, code: r.code, amountPaise: r.amount, status: r.status, at: r.createdAt.toISOString() })),
      profile: {
        trades: seeker.trades.map((t) => ({ trade: t.trade, typedAs: t.typedAs ?? null, years: t.yearsExperience, primary: t.isPrimary })),
        locality: seeker.locality,
        pincode: seeker.pincode,
        travelDistanceKm: seeker.travelDistanceKm,
        salaryMinPaise: seeker.minSalary,
        salaryMaxPaise: seeker.maxSalary,
        salaryPeriod: seeker.salaryPeriod,
        shiftPreference: seeker.shiftPreference,
        jobType: seeker.jobType,
        languages: seeker.languages.filter((l) => l.speaks).map((l) => l.language),
        qualification: seeker.qualification ?? seeker.educationLevel,
        referredBy: seeker.referredBy,
        registeredBy: seeker.registeredBy,
        heardFrom: seeker.heardFrom,
        dateOfBirth: seeker.dateOfBirth?.toISOString().slice(0, 10) ?? null,
        // As on the call agent's person page: when he can be called.
        bestTime: seeker.preferredCallWindowStart && seeker.preferredCallWindowEnd ? { start: seeker.preferredCallWindowStart, end: seeker.preferredCallWindowEnd } : null,
      },
      consents: consentItems(consents),
      registration: await this.registrationOf(seeker, consents),
      hitList: seeker.hits.map((h) => ({
        id: h.id,
        reason: h.reason,
        at: h.recordedAt.toISOString(),
        reversed: Boolean(h.reversedAt),
        superseded: Boolean(h.supersededAt),
        note: h.note,
      })),
      activity,
      placements: seeker.placements.map((p) => ({ id: p.id, code: p.code, status: p.status, business: p.business.name, joinedDate: p.joinedDate?.toISOString() ?? null })),
      history: events.slice(0, 80),
    };
  }

  /**
   * Close to a refund (guide, CEO home — decided 9 Nov): job seekers whose
   * 30-day guarantee runs out within the window (Settings, 15 days) with no
   * suitable offer yet, and businesses whose placement refund falls due
   * within the window because no replacement has been found.
   */
  async nearRefund(now: Date = new Date()): Promise<{ windowDays: number; rows: NearRefundRow[] }> {
    const policy = await this.pricing.current();
    const windowDays = policy.refundPriorityWindowDays;
    const guaranteeDays = policy.jobSeekerGuaranteeDays;
    const searchDays = policy.replacementSearchDays;

    // Job seekers: paid within (guaranteeDays - windowDays .. guaranteeDays] days ago.
    const oldest = new Date(now.getTime() - guaranteeDays * DAY_MS);
    const newest = new Date(now.getTime() - (guaranteeDays - windowDays) * DAY_MS);
    const seekers = await this.prisma.jobSeeker.findMany({
      where: {
        anonymisedAt: null,
        status: { notIn: ENDED_STATUSES },
        // Rev 211: close to a refund counts from the start of his 30 days (paid and ID passed).
        paymentReceivedAt: { not: null },
        guaranteeStartsAt: { gt: oldest, lte: newest },
      },
      include: {
        trades: { select: { trade: true, isPrimary: true } },
        registeredBy: { select: { id: true, name: true } },
        interviews: { select: { status: true, offerSentAt: true, slotStartsAt: true } },
        hits: { where: { reversedAt: null, supersededAt: null, reason: { in: [...REFUND_FORFEITING_HIT_REASONS] } }, select: { id: true } },
        payments: { where: { type: { in: ['activation', 'reactivation', 'activation_balance', 'refund'] } }, select: { type: true, status: true, amount: true, createdAt: true }, orderBy: { createdAt: 'desc' } },
      },
    });

    const rows: NearRefundRow[] = [];
    for (const s of seekers) {
      if (s.hits.length > 0) continue; // the refund already ended (declined, no reply or no-show)
      const paidAt = s.paymentReceivedAt as Date;
      if (s.payments.some((p) => p.type === 'refund' && p.createdAt >= paidAt && !['failed', 'rejected', 'reversed'].includes(p.status))) continue;
      const sinceGuarantee = s.interviews.filter((i) => i.offerSentAt >= paidAt);
      const suitableOffered = sinceGuarantee.some((i) => OFFER_STATUSES.includes(i.status));
      if (suitableOffered) continue;
      const left = daysLeft(s.guaranteeStartsAt as Date, guaranteeDays, now);
      const bucket = refundBucket(left, windowDays);
      if (!bucket) continue;
      const activation = s.payments.find((p) => (p.type === 'activation' || p.type === 'reactivation') && RECEIVED_STATUSES.includes(p.status));
      rows.push({
        kind: 'job_seeker',
        id: s.id,
        code: s.code,
        name: s.name,
        phone: s.phone,
        trade: s.trades.find((t) => t.isPrimary)?.trade ?? s.trades[0]?.trade ?? null,
        daysLeft: left,
        bucket,
        standing: {
          offers: sinceGuarantee.length,
          declined: sinceGuarantee.filter((i) => i.status === 'declined').length,
          interviewsUpcoming: sinceGuarantee.filter((i) => i.status === 'confirmed' && i.slotStartsAt > now).length,
          replacementsOffered: 0,
          replacementsRejected: 0,
        },
        agent: s.registeredBy,
        atStakePaise: activation ? paidInTotalPaise(activation, s.payments) : policy.activationFeePaise,
        recordId: s.id,
        businessName: null,
      });
    }

    // Businesses: placements in a replacement search whose refund falls due within the window.
    const searchStartFloor = new Date(now.getTime() - searchDays * DAY_MS);
    const searchStartCeil = new Date(now.getTime() - (searchDays - windowDays) * DAY_MS);
    const placements = await this.prisma.placement.findMany({
      where: {
        status: 'dropped_out',
        guaranteeEndedReason: null,
        dropoutReportedAt: { gt: searchStartFloor, lte: searchStartCeil },
      },
      include: {
        business: { select: { id: true, code: true, name: true, phone: true, accountAgentId: true } },
        vacancy: { select: { tradeSkill: true } },
        replacementCandidates: { select: { status: true } },
        payments: { where: { type: 'refund' }, select: { status: true } },
      },
    });
    const agentIds = [...new Set(placements.map((p) => p.business.accountAgentId).filter((x): x is string => Boolean(x)))];
    const agents = agentIds.length
      ? await this.prisma.staff.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true } })
      : [];
    const agentById = new Map(agents.map((a) => [a.id, a]));
    for (const p of placements) {
      if (p.replacementCandidates.some((r) => r.status === 'accepted')) continue;
      if (p.payments.some((r) => !['failed', 'rejected', 'reversed'].includes(r.status))) continue;
      const left = daysLeft(p.dropoutReportedAt as Date, searchDays, now);
      const bucket = refundBucket(left, windowDays);
      if (!bucket) continue;
      rows.push({
        kind: 'business',
        id: p.business.id,
        code: p.code,
        name: p.business.name,
        phone: p.business.phone,
        trade: p.vacancy.tradeSkill,
        daysLeft: left,
        bucket,
        standing: {
          offers: 0,
          declined: 0,
          interviewsUpcoming: 0,
          replacementsOffered: p.replacementCandidates.length,
          replacementsRejected: p.replacementCandidates.filter((r) => r.status === 'rejected').length,
        },
        agent: p.business.accountAgentId ? (agentById.get(p.business.accountAgentId) ?? null) : null,
        atStakePaise: p.placementFee,
        recordId: p.id,
        businessName: p.business.name,
      });
    }

    rows.sort((a, b) => a.daysLeft - b.daysLeft || b.atStakePaise - a.atStakePaise);
    return { windowDays, rows };
  }

  /** Totals for the close-to-a-refund row on the Command Center. */
  static summariseNearRefund(rows: readonly NearRefundRow[]) {
    const side = (kind: NearRefundRow['kind']) => {
      const list = rows.filter((r) => r.kind === kind);
      return {
        count: list.length,
        atStakePaise: sumPaise(list.map((r) => r.atStakePaise)),
        buckets: {
          '0-5': list.filter((r) => r.bucket === '0-5').length,
          '6-10': list.filter((r) => r.bucket === '6-10').length,
          '11-15': list.filter((r) => r.bucket === '11-15').length,
        },
        urgentAtStakePaise: sumPaise(list.filter((r) => r.bucket === '0-5').map((r) => r.atStakePaise)),
      };
    };
    return { jobSeekers: side('job_seeker'), businesses: side('business') };
  }

  /**
   * "Remind the agent": puts a call task on the agent's follow-up list for
   * this person (job seeker: who registered him; business: its account agent).
   * One open reminder per person; asking again returns the open one.
   */
  async remindAgent(actorId: string, body: { kind?: string; id?: string }, now: Date = new Date()) {
    const kind = body?.kind;
    const id = body?.id;
    if ((kind !== 'job_seeker' && kind !== 'placement') || !id) {
      throw new BadRequestException('kind (job_seeker or placement) and id are required');
    }
    let subjectType: 'job_seeker' | 'business';
    let subjectId: string;
    let subjectCode: string;
    let agentId: string | null;
    let relatedId: string | null = null;
    if (kind === 'job_seeker') {
      const seeker = await this.prisma.jobSeeker.findUnique({ where: { id }, select: { id: true, code: true, registeredByStaffId: true } });
      if (!seeker) throw new NotFoundException(`Job seeker '${id}' not found`);
      subjectType = 'job_seeker';
      subjectId = seeker.id;
      subjectCode = seeker.code;
      agentId = seeker.registeredByStaffId;
    } else {
      const placement = await this.prisma.placement.findUnique({
        where: { id },
        select: { id: true, code: true, business: { select: { id: true, accountAgentId: true } } },
      });
      if (!placement) throw new NotFoundException(`Placement '${id}' not found`);
      subjectType = 'business';
      subjectId = placement.business.id;
      subjectCode = placement.code;
      agentId = placement.business.accountAgentId;
      relatedId = placement.id;
    }
    if (!agentId) throw new BadRequestException('Nobody is assigned to this record yet, so there is no agent to remind');

    const existing = await this.prisma.followUpTask.findFirst({
      where: { kind: 'refund_priority_call', subjectType, subjectId, status: 'pending' },
    });
    if (existing) return { task: existing, created: false };

    const code = await this.ids.generateCode('follow_up_task');
    const task = await this.prisma.followUpTask.create({
      data: {
        code,
        kind: 'refund_priority_call',
        subjectType,
        subjectId,
        relatedType: relatedId ? 'placement' : null,
        relatedId,
        dueAt: now,
        assignedStaffId: agentId,
      },
    });
    await this.audit.log({
      actorId,
      action: 'refund_priority_reminder_sent',
      entityType: subjectType,
      entityCode: subjectCode,
      after: { followUpTaskCode: code, assignedStaffId: agentId },
      changedFields: ['followUpTask'],
    });
    return { task, created: true };
  }
}

type ConsentRow = { purpose: string; granted: boolean; grantedAt: Date | null; withdrawnAt: Date | null; createdAt: Date };

/**
 * Each consent item a job seeker is asked for, once (17 Nov): the five required ones and the optional
 * promotions, in the order of the consent page, each with its latest state — given (when it was first
 * given, as long as it stands), withdrawn (when), or not given. Several rows for one item (two links, an
 * older notice version, a re-grant after a withdrawal) show as one; no row is hidden from the database.
 */
type RegistrationSeeker = Prisma.JobSeekerGetPayload<{ include: { identityVerifications: true } }>;

/** The 30-day guarantee of a job seeker (rev 211: from guaranteeStartsAt, paid and ID passed); no amount. */
export function guaranteeOf(
  seeker: { status: string; paymentReceivedAt: Date | null; guaranteeStartsAt: Date | null },
  days: number,
  now: Date,
) {
  const counting = seeker.guaranteeStartsAt && !ENDED_STATUSES.includes(seeker.status);
  return {
    days,
    paidAt: seeker.paymentReceivedAt?.toISOString() ?? null,
    // Rev 211: when his 30 days started (paid and ID passed); null while "Paid, waiting for ID".
    startsAt: seeker.guaranteeStartsAt?.toISOString() ?? null,
    paidWaitingForId: seeker.status === PAID_WAITING_ID,
    daysLeft: counting ? daysLeft(seeker.guaranteeStartsAt as Date, days, now) : null,
  };
}

export function consentItems(rows: ConsentRow[]) {
  return JOB_SEEKER_CONSENT_PURPOSES.map((purpose) => {
    const mine = rows.filter((c) => c.purpose === purpose);
    const live = mine.filter((c) => c.granted && !c.withdrawnAt && c.grantedAt).sort((a, b) => a.grantedAt!.getTime() - b.grantedAt!.getTime())[0];
    const latest = [...mine].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    const required = (JOB_SEEKER_REQUIRED_CONSENT_PURPOSES as readonly string[]).includes(purpose);
    if (live) return { purpose, required, granted: true, withdrawn: false, at: live.grantedAt!.toISOString() };
    if (latest?.withdrawnAt) return { purpose, required, granted: false, withdrawn: true, at: latest.withdrawnAt.toISOString() };
    return { purpose, required, granted: false, withdrawn: false, at: null };
  });
}

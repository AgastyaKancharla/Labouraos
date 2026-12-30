import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { isTestSetup } from '../../common/customer-auth/customer-otp-test-mode';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RECEIVED_STATUSES, istDayKey } from '../ceo-portal/ceo-common';
import { BUSINESS_PAID_TYPES } from '../ceo-portal/ceo-businesses.service';
import { TEST_SEEKER_CODE_PREFIX } from '../ceo-portal/ceo-job-seekers.service';
import { NOT_COVERED_BY_FIRST_HIRE } from '../ceo-portal/ceo-money.service';
import { RecordWheres } from '../ceo-portal/record-scope';
import { LIVE_VACANCY_STATUSES } from '../vacancy/live-vacancy-count';
import {
  BusinessGraphs,
  GraphDays,
  JobSeekerGraphs,
  SEEKER_PAYMENT_TYPES,
  buildBusinessGraphs,
  buildJobSeekerGraphs,
  cacheSeconds,
  firstSignatures,
  graphRange,
  leaveOutPhones,
} from './list-graphs.rules';
import { firstPaymentPrices } from '../pricing/first-payment-price';

const MAX_SEEKERS = 50000;
const MAX_ROWS = 20000;
const MAX_CACHE_ENTRIES = 200;

export interface GraphViewer {
  id: string;
  role: string;
}

export interface GraphRequest {
  days: GraphDays;
  /** Only the CEO route passes true: with false no rupee figure is computed or sent. */
  money: boolean;
  viewer: GraphViewer;
  /** 'all' for the CEO, else the section of the Manager's or Team Lead's page. */
  section: string;
  /** The viewer's record filters (null = everything). Loaded only when the answer is not cached. */
  scope: () => Promise<RecordWheres | null>;
  /** For tests. */
  now?: Date;
}

/**
 * The numbers behind the graph strips on the Job Seekers and Businesses pages (owner, 23 Dec 2026). Read-only:
 * nothing is written, nothing is added to the schema. The meanings are in list-graphs.rules.ts.
 */
@Injectable()
export class ListGraphsService {
  private readonly log = new Logger(ListGraphsService.name);
  private readonly cache = new Map<string, { at: number; value: unknown }>();

  constructor(private readonly prisma: PrismaService) {}

  // ----- cache ---------------------------------------------------------------------------------------------------

  private async cached<T>(page: string, req: GraphRequest, now: Date, build: () => Promise<T>): Promise<T> {
    const ttl = cacheSeconds() * 1000;
    if (ttl <= 0) return build();
    const key = [page, req.days, req.money, req.viewer.role, req.viewer.role === 'ceo' ? 'all' : req.viewer.id, req.section, istDayKey(now)].join('|');
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value as T;
    const value = await build();
    this.cache.delete(key);
    this.cache.set(key, { at: Date.now(), value });
    while (this.cache.size > MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
    return value;
  }

  // ----- who is left out (plan 1.2) ------------------------------------------------------------------------------

  private seekerBase(scope: Prisma.JobSeekerWhereInput | null, leaveOut: string[]): Prisma.JobSeekerWhereInput {
    const and: Prisma.JobSeekerWhereInput[] = [{ anonymisedAt: null }, NOT_BANNED_SEEKER];
    if (!isTestSetup()) and.push({ NOT: { code: { startsWith: TEST_SEEKER_CODE_PREFIX } } });
    if (leaveOut.length) and.push({ phone: { notIn: leaveOut } });
    if (scope) and.push(scope);
    return { AND: and };
  }

  private businessBase(scope: Prisma.BusinessWhereInput | null, leaveOut: string[], bannedIds: string[]): Prisma.BusinessWhereInput {
    const and: Prisma.BusinessWhereInput[] = [{ anonymisedAt: null }];
    if (bannedIds.length) and.push({ id: { notIn: bannedIds } });
    if (leaveOut.length) and.push({ phone: { notIn: leaveOut } });
    if (scope) and.push(scope);
    return { AND: and };
  }

  // ----- job seekers ---------------------------------------------------------------------------------------------

  async jobSeekers(req: GraphRequest): Promise<JobSeekerGraphs> {
    const now = req.now ?? new Date();
    return this.cached('job-seekers', req, now, async () => {
      const wheres = await req.scope();
      const range = graphRange(now, req.days);
      const base = this.seekerBase(wheres?.seeker ?? null, leaveOutPhones());
      const inRangeAt = { gte: range.from, lte: range.to };

      const [tradeRows, seekers, payments, placements] = await Promise.all([
        this.prisma.trade.findMany({ where: { active: true }, select: { name: true, alsoCalled: true, category: true } }),
        this.prisma.jobSeeker.findMany({
          where: base,
          select: { id: true, status: true, createdAt: true, trades: { select: { trade: true } } },
          take: MAX_SEEKERS,
        }),
        this.prisma.payment.findMany({
          where: {
            type: { in: SEEKER_PAYMENT_TYPES },
            status: { in: RECEIVED_STATUSES },
            amount: { gt: 0 },
            AND: [{ OR: [{ confirmedAt: inRangeAt }, { confirmedAt: null, paidAt: inRangeAt }] }, { jobSeeker: base }],
          },
          select: { type: true, amount: true, expectedAmountPaise: true, confirmedAt: true, paidAt: true, jobSeekerId: true },
          take: MAX_ROWS,
        }),
        this.prisma.placement.findMany({
          where: { joinedDate: inRangeAt, status: { not: 'cancelled' }, jobSeeker: base },
          select: { jobSeekerId: true },
          take: MAX_ROWS,
        }),
      ]);

      const answer = buildJobSeekerGraphs({
        now,
        days: req.days,
        money: req.money,
        tradeRows,
        seekers: seekers.map((s) => ({ id: s.id, status: s.status, createdAt: s.createdAt, trades: s.trades.map((t) => t.trade) })),
        payments: payments.map((p) => ({ type: p.type, amount: p.amount, expectedAmountPaise: p.expectedAmountPaise, at: p.confirmedAt ?? p.paidAt, jobSeekerId: p.jobSeekerId })),
        firstPaymentPrices: await firstPaymentPrices(this.prisma),
        joinedSeekerIds: placements.map((p) => p.jobSeekerId),
      });
      if (seekers.length >= MAX_SEEKERS || payments.length >= MAX_ROWS || placements.length >= MAX_ROWS) {
        this.log.warn('list-graphs: job seeker graphs were cut at the hard row limit');
        answer.truncated = true;
      }
      return answer;
    });
  }

  // ----- businesses ----------------------------------------------------------------------------------------------

  async businesses(req: GraphRequest): Promise<BusinessGraphs> {
    const now = req.now ?? new Date();
    return this.cached('businesses', req, now, async () => {
      const wheres = await req.scope();
      const range = graphRange(now, req.days);
      const inRangeAt = { gte: range.from, lte: range.to };
      const bans = await this.prisma.permanentBan.findMany({ where: { subjectType: 'business', liftedAt: null }, select: { subjectId: true } });
      const base = this.businessBase(wheres?.business ?? null, leaveOutPhones(), [...new Set(bans.map((b) => b.subjectId))]);

      const vacancyAnd: Prisma.VacancyWhereInput[] = [{ business: base }, { OR: [{ createdAt: inRangeAt }, { status: { in: LIVE_VACANCY_STATUSES } }] }];
      if (wheres) vacancyAnd.push(wheres.vacancy);

      const [tradeRows, added, agreements, vacancies, payments] = await Promise.all([
        this.prisma.trade.findMany({ where: { active: true }, select: { name: true, alsoCalled: true, category: true } }),
        this.prisma.business.findMany({ where: { AND: [base, { createdAt: inRangeAt }] }, select: { createdAt: true }, take: MAX_ROWS }),
        this.prisma.businessAgreement.findMany({
          where: { business: base, signedAt: { lte: range.to } },
          select: { businessId: true, signedAt: true },
          orderBy: { signedAt: 'asc' },
          take: MAX_ROWS,
        }),
        this.prisma.vacancy.findMany({
          where: { AND: vacancyAnd },
          select: { createdAt: true, status: true, headcount: true, tradeSkill: true, replacementForPlacementId: true },
          take: MAX_ROWS,
        }),
        this.prisma.payment.findMany({
          where: {
            type: { in: BUSINESS_PAID_TYPES },
            status: { in: RECEIVED_STATUSES },
            amount: { gt: 0 },
            AND: [
              NOT_COVERED_BY_FIRST_HIRE,
              { OR: [{ confirmedAt: inRangeAt }, { confirmedAt: null, paidAt: inRangeAt }] },
              { OR: [{ business: base }, { businessId: null, placement: { business: base } }] },
            ],
          },
          select: { type: true, amount: true, confirmedAt: true, paidAt: true, businessId: true, placement: { select: { businessId: true } } },
          take: MAX_ROWS,
        }),
      ]);

      const answer = buildBusinessGraphs({
        now,
        days: req.days,
        money: req.money,
        tradeRows,
        addedAt: added.map((b) => b.createdAt),
        firstSignedAt: firstSignatures(agreements),
        vacancies,
        payments: payments.map((p) => ({ type: p.type, amount: p.amount, at: p.confirmedAt ?? p.paidAt, businessId: p.businessId ?? p.placement?.businessId ?? null })),
      });
      if ([added, agreements, vacancies, payments].some((rows) => rows.length >= MAX_ROWS)) {
        this.log.warn('list-graphs: business graphs were cut at the hard row limit');
        answer.truncated = true;
      }
      return answer;
    });
  }
}

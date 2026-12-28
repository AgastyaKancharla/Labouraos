import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { JwtPayload } from '../../../common/auth/jwt-payload.interface';
import { PricingService } from '../../pricing/pricing.service';
import { MatchesService } from '../../matches/matches.service';
import { POOL_VACANCY_STATUSES } from '../../matches/match-preview.rules';
import { PayGateService } from '../../pay-gates/pay-gate.service';
import { tradeTier, TradeResolver } from '../../trade/related-trades';
import { LIVE_REFUND_STATUSES, RECEIVED_PAYMENT_STATUSES } from '../../growth/growth.constants';
import { FIRST_HIRE_PAYMENT_TYPE } from '../../first-hire/first-hire.rules';
import { ACCEPTED_INTERVIEW_STATUSES } from '../../ceo-portal/job-seeker-funnel';
import { isOwnerAccount } from '../../staff/owner-account';
import { homeFees, HomeFees } from './home-fees';
import { BusinessIn, Fit, Rules, VacancyIn } from './vacancies.rules';

/** A placement in one of these no longer takes one of the vacancy's places (the same list Matches uses). */
const NOT_TAKING = ['cancelled', 'dropped_out', 'replaced', 'rejected'];

export interface VacancyUniverse {
  businesses: BusinessIn[];
  vacancies: VacancyIn[];
  fits: Fit[];
  rules: Rules;
  fees: HomeFees;
  /** The job seekers who could be sent (the Matches pool) and how their trades are read. */
  seekers: Array<{ id: string; trades: Array<{ trade: string; isPrimary: boolean; yearsExperience: number | null }> }>;
  resolver: TradeResolver;
  now: Date;
}

/** Reads every business that is not removed or banned, its vacancies that still need people, and who could be sent to them. */
@Injectable()
export class CeoHomeVacanciesRead {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly matches: MatchesService,
    private readonly payGates: PayGateService,
  ) {}

  async universe(actor: JwtPayload): Promise<VacancyUniverse> {
    const policy = await this.pricing.current();
    const fees = homeFees(policy);
    // The Matches tab's own pool and fit rules, so this page can never disagree with it (reuse, not a copy).
    const pool = await this.matches['load'](actor, {});
    const bucket = this.matches['bucketSeekers'](pool.seekers, pool.resolver);
    const payStates = await this.payGates.states(pool.seekers.map((s) => s.id));
    const paid = (id: string) => (payStates.get(id) ?? 'unpaid') !== 'unpaid';

    const banned = await this.prisma.permanentBan.findMany({ where: { subjectType: 'business', liftedAt: null }, select: { subjectId: true } });
    const businessRows = await this.prisma.business.findMany({
      where: { anonymisedAt: null, id: { notIn: banned.map((b) => b.subjectId) } },
      select: {
        id: true, code: true, name: true, city: true, locality: true, accountAgentId: true,
        firstHirePlan: true, firstHirePaidAt: true, firstHirePaidOutside: true, firstHireFeePaise: true,
        agreements: { take: 1, select: { id: true } },
        payments: {
          where: { OR: [{ type: FIRST_HIRE_PAYMENT_TYPE }, { type: 'refund', refundKind: 'first_hire_unfilled' }] },
          select: { type: true, status: true, amount: true, method: true, confirmedBy: true, createdAt: true, paidAt: true, confirmedAt: true },
        },
        placements: { where: { status: { not: 'cancelled' } }, select: { vacancyId: true, joinedDate: true, paidAt: true, firstHireCreditPaise: true } },
        interviews: { select: { vacancyId: true, status: true, result: true, resultRecordedAt: true } },
      },
    });
    const ids = businessRows.map((b) => b.id);
    const vacancyRows = await this.prisma.vacancy.findMany({
      where: { businessId: { in: ids }, status: { in: [...POOL_VACANCY_STATUSES] } },
      select: {
        id: true, code: true, businessId: true, tradeSkill: true, status: true, headcount: true,
        salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true, createdAt: true,
        capturedBy: { select: { name: true, role: true, isOwnerAccount: true } },
        placements: { where: { status: { notIn: NOT_TAKING } }, select: { id: true } },
      },
    });
    const agentIds = [...new Set(businessRows.flatMap((b) => (b.accountAgentId ? [b.accountAgentId] : [])))];
    const agents = await this.prisma.staff.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true } });
    const agentName = new Map(agents.map((a) => [a.id, a.name]));

    const businesses: BusinessIn[] = businessRows.map((b) => {
      const fees499 = b.payments.filter((p) => p.type === FIRST_HIRE_PAYMENT_TYPE);
      const since = b.firstHirePaidAt;
      return {
        id: b.id, code: b.code, name: b.name, city: b.city, locality: b.locality,
        agentName: (b.accountAgentId && agentName.get(b.accountAgentId)) || null,
        firstHirePlan: b.firstHirePlan, firstHirePaidAt: b.firstHirePaidAt, firstHirePaidOutside: b.firstHirePaidOutside,
        firstHireFeePaise: b.firstHireFeePaise, signed: b.agreements.length > 0,
        payments: fees499,
        refunded: b.payments.some((p) => p.type === 'refund' && (LIVE_REFUND_STATUSES as readonly string[]).includes(p.status)),
        creditedHires: b.placements.filter((p) => (p.firstHireCreditPaise ?? 0) > 0 && p.paidAt).length,
        anySelection: b.placements.length > 0,
        turnDowns: since ? b.interviews.filter((i) => i.result === 'not_selected' && i.resultRecordedAt && i.resultRecordedAt >= since).length : 0,
      };
    });

    const accepted: readonly string[] = ACCEPTED_INTERVIEW_STATUSES;
    const interviews = businessRows.flatMap((b) => b.interviews);
    const placements = businessRows.flatMap((b) => b.placements);
    const fits: Fit[] = [];
    const vacancies: VacancyIn[] = vacancyRows.map((v) => {
      // The pool row carries what the fit rules need (area, shift, age); a vacancy that is full is not in the pool.
      const full = pool.vacancies.find((p) => p.id === v.id);
      if (full) {
        for (const f of this.matches['fitsForVacancy'](full, bucket, pool.policy, pool.now, pool.resolver, pool.skip)) {
          if (f.fit.tier === 'same' && f.fit.ask.length === 0) fits.push({ seekerId: f.seeker.id, paid: paid(f.seeker.id), vacancyId: v.id });
        }
      }
      const removed = pool.skip.removed.get(v.id);
      const sameWork = pool.seekers.filter(
        (s) => !pool.skip.hidden.has(s.id) && !removed?.has(s.id) && tradeTier(s.trades, v.tradeSkill, pool.resolver)?.tier === 'same',
      );
      return {
        id: v.id, code: v.code, businessId: v.businessId, title: v.tradeSkill, status: v.status, headcount: v.headcount, placed: v.placements.length,
        salaryMinPaise: v.salaryMinPaise, salaryMaxPaise: v.salaryMaxPaise, salaryPeriod: v.salaryPeriod, createdAt: v.createdAt,
        addedBy: v.capturedBy ? `${v.capturedBy.name}${isOwnerAccount(v.capturedBy) ? ' (test account)' : ''}` : null,
        pool: { sameWork: sameWork.length, paid: sameWork.filter((s) => paid(s.id)).length },
        counts: {
          interviews: interviews.filter((i) => i.vacancyId === v.id && accepted.includes(i.status)).length,
          selected: interviews.filter((i) => i.vacancyId === v.id && i.result === 'selected').length,
          joined: placements.filter((p) => p.vacancyId === v.id && p.joinedDate).length,
        },
      };
    });

    return {
      businesses,
      vacancies,
      fits,
      fees,
      rules: {
        refundDays: policy.firstHireRefundDays,
        turnDownLimit: policy.firstHireRefundTurnDowns,
        firstHirePaise: policy.firstHireFeePaise,
        receivedStatuses: RECEIVED_PAYMENT_STATUSES,
      },
      seekers: pool.seekers,
      resolver: pool.resolver,
      now: pool.now,
    };
  }
}

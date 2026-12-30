import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { JwtPayload } from '../../../common/auth/jwt-payload.interface';
import { NOT_BANNED_SEEKER } from '../../../common/banned/not-banned';
import { BALANCE_PAYMENT_TYPE } from '../../../common/money/two-part-fee';
import { PricingService } from '../../pricing/pricing.service';
import { PayGateService } from '../../pay-gates/pay-gate.service';
import { tradeTier } from '../../trade/related-trades';
import { LIVE_REFUND_STATUSES, RECEIVED_PAYMENT_STATUSES } from '../../growth/growth.constants';
import { ACCEPTED_INTERVIEW_STATUSES } from '../../ceo-portal/job-seeker-funnel';
import { CeoHomeVacanciesRead, VacancyUniverse } from '../vacancies/vacancies.read';
import { businessRows, homeVacancyState, inBengaluru, peopleNeeded } from '../vacancies/vacancies.rules';
import { homeInterviews, HomeInterviews, PaidSeekerIn, SeekerVacancyIn } from './interviews.rules';

const DAY_MS = 24 * 60 * 60_000;
/** A closed profile has no running clock. */
const CLOSED_SEEKER = ['deactivated', 'refunded', 'closed', 'banned'];

function seekerVacancyState(signed: boolean, status: string): SeekerVacancyIn['state'] {
  const { stuckReason } = homeVacancyState(signed, status);
  return stuckReason === null ? 'ready' : stuckReason === 'agreement_not_signed' ? 'not_signed' : 'not_confirmed';
}

@Injectable()
export class CeoHomeInterviewsRead {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly payGates: PayGateService,
    private readonly vacancies: CeoHomeVacanciesRead,
  ) {}

  async read(actor: JwtPayload, range: { from: Date; lastDay: Date; to: Date }): Promise<HomeInterviews> {
    const universe = await this.vacancies.universe(actor);
    const now = universe.now;
    const policy = await this.pricing.current();
    const inRange = { gte: range.from, lt: range.to };

    const [interviews, next7Days, offeredWaiting, results, placements] = await Promise.all([
      this.prisma.interview.findMany({ where: { slotStartsAt: inRange }, select: { status: true, result: true, slotStartsAt: true } }),
      this.prisma.interview.count({ where: { status: 'confirmed', slotStartsAt: { gt: now, lte: new Date(now.getTime() + 7 * DAY_MS) } } }),
      this.prisma.interview.count({ where: { status: 'offered' } }),
      this.prisma.interview.findMany({
        where: { result: { in: ['selected', 'not_selected'] }, resultRecordedAt: inRange },
        select: { id: true, result: true, jobSeekerId: true, placement: { select: { paidAt: true } } },
      }),
      this.prisma.placement.findMany({
        where: {
          OR: [
            { joinedDate: inRange },
            { joiningDate: inRange },
            { dropoutReportedAt: inRange },
            { joinedDate: { gte: new Date(now.getTime() - (policy.replacementWindowDays + 1) * DAY_MS) } },
            { status: 'dropped_out', guaranteeEndedReason: null },
          ],
        },
        select: { status: true, joiningDate: true, joinedDate: true, dropoutReportedAt: true, guaranteeEndedReason: true },
      }),
    ]);
    const chosen = results.filter((r) => r.result === 'selected');
    const chosenStates = await this.payGates.states(chosen.map((r) => r.jobSeekerId));

    // The business clocks are the ones section 4 shows: one rule for both.
    const businessClocks = businessRows(universe.businesses, universe.vacancies, universe.rules, now).flatMap((b) =>
      b.firstHire.clock?.goesBack ? [{ name: b.name, endsOn: b.firstHire.clock.endsOn }] : [],
    );

    return homeInterviews(
      {
        interviews,
        next7Days,
        offeredWaiting,
        selected: chosen.map((r) => ({ feePaid: Boolean(r.placement?.paidAt), balanceDue: chosenStates.get(r.jobSeekerId) === 'first' })),
        notSelected: results.length - chosen.length,
        placements: placements.map((p) => ({ ...p, inSearch: p.status === 'dropped_out' && p.guaranteeEndedReason === null })),
        paidSeekers: await this.paidSeekers(universe, policy.jobSeekerGuaranteeDays),
        businessClocks,
        guaranteeDays: policy.jobSeekerGuaranteeDays,
        replacementWindowDays: policy.replacementWindowDays,
        businessDays: policy.firstHireRefundDays,
        openVacancies: universe.vacancies.filter((v) => peopleNeeded(v) > 0).length,
      },
      range,
      universe.fees,
      now,
    );
  }

  /** Paid job seekers whose days are running: started, not over, not refunded. */
  private async paidSeekers(universe: VacancyUniverse, days: number): Promise<PaidSeekerIn[]> {
    const now = universe.now;
    const rows = await this.prisma.jobSeeker.findMany({
      where: {
        AND: [
          { anonymisedAt: null, status: { notIn: CLOSED_SEEKER }, guaranteeStartsAt: { gt: new Date(now.getTime() - days * DAY_MS), lte: now } },
          NOT_BANNED_SEEKER,
        ],
      },
      select: {
        id: true, code: true, name: true, locality: true, city: true, paymentReceivedAt: true, guaranteeStartsAt: true,
        trades: { select: { trade: true, isPrimary: true, yearsExperience: true } },
        payments: {
          where: { type: { in: ['activation', BALANCE_PAYMENT_TYPE, 'refund'] } },
          select: { type: true, status: true, amount: true, createdAt: true },
        },
        interviews: { select: { status: true, result: true, candidateArrivedAt: true } },
        placements: { where: { status: { not: 'cancelled' } }, select: { joinedDate: true } },
      },
    });
    const business = new Map(universe.businesses.map((b) => [b.id, b]));
    const received: readonly string[] = RECEIVED_PAYMENT_STATUSES;
    const refundLive: readonly string[] = LIVE_REFUND_STATUSES;
    const accepted: readonly string[] = ACCEPTED_INTERVIEW_STATUSES;

    return rows.flatMap((s) => {
      const paidPaise = s.payments.filter((p) => p.type !== 'refund' && received.includes(p.status)).reduce((sum, p) => sum + p.amount, 0);
      const startedAt = s.guaranteeStartsAt!;
      const paidAt = s.paymentReceivedAt;
      if (!paidAt || !paidPaise) return [];
      if (s.payments.some((p) => p.type === 'refund' && refundLive.includes(p.status) && p.createdAt >= paidAt)) return [];
      const vacancies: SeekerVacancyIn[] = universe.vacancies.flatMap((v) => {
        const b = business.get(v.businessId);
        if (!b || peopleNeeded(v) === 0 || tradeTier(s.trades, v.title, universe.resolver)?.tier !== 'same') return [];
        return [{
          code: v.code,
          title: v.title,
          businessName: b.name,
          city: b.city,
          outside: !inBengaluru(b.city),
          state: seekerVacancyState(b.signed, v.status),
        }];
      });
      const selected = s.interviews.some((i) => i.result === 'selected') || s.placements.length > 0;
      const went = selected || s.interviews.some((i) => i.status === 'completed' || i.result === 'not_selected' || i.candidateArrivedAt !== null);
      const saidYes = went || s.interviews.some((i) => accepted.includes(i.status));
      return [{
        id: s.id,
        code: s.code,
        name: s.name,
        trade: (s.trades.find((t) => t.isPrimary) ?? s.trades[0])?.trade ?? null,
        area: s.locality?.trim() || s.city,
        paidAt,
        clockStartedAt: startedAt,
        paidPaise,
        vacancies,
        interviews: s.interviews.filter((i) => accepted.includes(i.status)).length,
        steps: {
          offered: saidYes || s.interviews.length > 0,
          saidYes,
          went,
          selected,
          joined: s.placements.some((p) => p.joinedDate !== null),
        },
      }];
    });
  }
}

import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { localCalendarToUtc } from '../../common/time/period-boundary';
import { PricingService } from '../pricing/pricing.service';
import { REFUND_FORFEITING_HIT_REASONS } from '../job-seeker/job-seeker-refund-guards';
import {
  GUARANTEE_STATES,
  GuaranteeState,
  LIVE_REFUND_STATUSES,
  RECEIVED_PAYMENT_STATUSES,
} from './growth.constants';
import {
  ChainPlacement,
  classifyActivationPayment,
  classifyPlacementFeePayment,
  ExposureResult,
} from './guarantee-exposure';
import { loadStandingWithdrawals } from '../consent/consent-withdrawal-state';
import { firstHireRefundDue } from '../first-hire/first-hire.rules';

export interface GuaranteeBucket {
  receivedPaise: number;
  /** under_guarantee + refund_due: money in the bank that could still have to go back. */
  couldGoBackPaise: number;
  underGuaranteePaise: number;
  refundDuePaise: number;
  refundedPaise: number;
  safelyEarnedPaise: number;
  counts: Record<GuaranteeState, number>;
}

export interface GuaranteeTotals {
  total: GuaranteeBucket;
  /** ₹499 registration fees (30-day guarantee). */
  activation: GuaranteeBucket;
  /** Placement fees as received, GST included (60-day guarantee and replacement windows). */
  placementFee: GuaranteeBucket;
  /** The business ₹499 first hire: could go back while its 15-day first-hire window is open (owner, 4 Dec 2026). */
  firstHire: GuaranteeBucket;
}

export interface GuaranteeRow {
  paymentCode: string;
  type: 'activation' | 'placement_fee' | 'first_hire';
  subjectCode: string | null;
  amountPaise: number;
  receivedAt: string;
  state: GuaranteeState;
  guaranteeEndsAt: string | null;
}

export interface MoneyUnderGuaranteeResult {
  asOf: string;
  /** Money received in the chosen IST date range, each rupee in its state as of now. */
  range: ({ from: string; to: string } & GuaranteeTotals) | null;
  /** Every rupee ever received, in its state as of now. */
  asOfNow: GuaranteeTotals;
  rows?: GuaranteeRow[];
}

interface ClassifiedPayment {
  row: GuaranteeRow;
  receivedAt: Date;
}

/** A placement whose candidate was selected or is working (not cancelled, not ended). */
const SELECTED_OR_WORKING = ['awaiting_payment', 'confirmed', 'active'] as const;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function emptyBucket(): GuaranteeBucket {
  return {
    receivedPaise: 0,
    couldGoBackPaise: 0,
    underGuaranteePaise: 0,
    refundDuePaise: 0,
    refundedPaise: 0,
    safelyEarnedPaise: 0,
    counts: Object.fromEntries(GUARANTEE_STATES.map((state) => [state, 0])) as Record<GuaranteeState, number>,
  };
}

function addTo(bucket: GuaranteeBucket, amount: number, state: GuaranteeState) {
  bucket.receivedPaise += amount;
  bucket.counts[state] += 1;
  if (state === 'under_guarantee') bucket.underGuaranteePaise += amount;
  if (state === 'refund_due') bucket.refundDuePaise += amount;
  if (state === 'refunded') bucket.refundedPaise += amount;
  if (state === 'safely_earned') bucket.safelyEarnedPaise += amount;
  bucket.couldGoBackPaise = bucket.underGuaranteePaise + bucket.refundDuePaise;
}

function totalsOf(items: ClassifiedPayment[]): GuaranteeTotals {
  const totals: GuaranteeTotals = { total: emptyBucket(), activation: emptyBucket(), placementFee: emptyBucket(), firstHire: emptyBucket() };
  for (const { row } of items) {
    addTo(totals.total, row.amountPaise, row.state);
    addTo(row.type === 'activation' ? totals.activation : row.type === 'first_hire' ? totals.firstHire : totals.placementFee, row.amountPaise, row.state);
  }
  return totals;
}

/** "2026-11-01" read as an IST calendar date; returns that day's IST midnight in UTC. */
export function istDayStart(value: string, label: string): Date {
  const match = DATE_RE.exec(value);
  if (!match) throw new BadRequestException(`${label} must be a date like 2026-11-01`);
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const start = localCalendarToUtc(year, month, day);
  if (isNaN(start.getTime())) throw new BadRequestException(`${label} must be a real date`);
  return start;
}

/**
 * N1 "Money still under guarantee" (confirmed 11 Nov), for the CEO Command Center and
 * the Finance reports. Of the money received, how much could still have to go back
 * (₹499s inside their 30 days, placement fees inside their 60 days including the
 * replacement windows) and how much is safely earned. Computed fresh, never stored.
 * Only the CEO and Finance call it (the controller); Managers see no money.
 */
@Injectable()
export class MoneyUnderGuaranteeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricingService: PricingService,
  ) {}

  async report(
    options: { from?: string; to?: string; includeRows?: boolean },
    now: Date = new Date(),
  ): Promise<MoneyUnderGuaranteeResult> {
    let range: { from: string; to: string; start: Date; end: Date } | null = null;
    if (options.from || options.to) {
      if (!options.from || !options.to) throw new BadRequestException('Send both from and to, or neither');
      const start = istDayStart(options.from, 'from');
      const toStart = istDayStart(options.to, 'to');
      if (toStart.getTime() < start.getTime()) throw new BadRequestException('to must not be before from');
      const end = new Date(toStart.getTime() + 24 * 60 * 60 * 1000); // to is inclusive
      range = { from: options.from, to: options.to, start, end };
    }

    // The guarantee state of each placement chain (by its first placement), so a ₹499 first hire
    // that took the guarantee follows the chain its refund would come from.
    const chainStates = new Map<string, ExposureResult>();
    const placementItems = await this.placementFeeItems(now, chainStates);
    const items = [...(await this.activationItems(now)), ...placementItems, ...(await this.firstHireItems(now, chainStates))];
    items.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime() || a.row.paymentCode.localeCompare(b.row.paymentCode));
    const inRange = range
      ? items.filter((item) => item.receivedAt >= range!.start && item.receivedAt < range!.end)
      : null;

    return {
      asOf: now.toISOString(),
      range: range && inRange ? { from: range.from, to: range.to, ...totalsOf(inRange) } : null,
      asOfNow: totalsOf(items),
      ...(options.includeRows ? { rows: (inRange ?? items).map((item) => item.row) } : {}),
    };
  }

  private receivedAt(payment: { confirmedAt: Date | null; paidAt: Date | null; createdAt: Date }): Date {
    return payment.confirmedAt ?? payment.paidAt ?? payment.createdAt;
  }

  private async activationItems(now: Date): Promise<ClassifiedPayment[]> {
    const policy = await this.pricingService.current();
    const payments = await this.prisma.payment.findMany({
      where: { type: 'activation', status: { in: [...RECEIVED_PAYMENT_STATUSES] }, jobSeekerId: { not: null } },
      select: {
        code: true, amount: true, confirmedAt: true, paidAt: true, createdAt: true, jobSeekerId: true,
        jobSeeker: { select: { code: true, status: true, paymentReceivedAt: true, guaranteeStartsAt: true } },
      },
    });
    if (payments.length === 0) return [];
    const seekerIds = [...new Set(payments.map((p) => p.jobSeekerId!))];

    const [refunds, hits, withdrawn, bypassFlags, bypassFollowUps, livePlacements] = await Promise.all([
      this.prisma.payment.findMany({
        where: { type: 'refund', jobSeekerId: { in: seekerIds }, status: { in: [...LIVE_REFUND_STATUSES] } },
        select: { jobSeekerId: true, createdAt: true },
      }),
      this.prisma.jobSeekerHit.findMany({
        where: {
          jobSeekerId: { in: seekerIds },
          reason: { in: [...REFUND_FORFEITING_HIT_REASONS] },
          reversedAt: null,
          supersededAt: null,
        },
        select: { jobSeekerId: true },
      }),
      // Only a withdrawal that still stands (not given again later) counts (rev 200).
      loadStandingWithdrawals(this.prisma, seekerIds).then((standing) => [...standing].map(([subjectId, withdrawnAt]) => ({ subjectId, withdrawnAt }))),
      this.prisma.reviewFlag.findMany({
        where: { subjectType: 'job_seeker', subjectId: { in: seekerIds }, kind: 'bypass_suspected', status: 'open' },
        select: { subjectId: true },
      }),
      this.prisma.followUpTask.findMany({
        where: {
          subjectType: 'job_seeker',
          subjectId: { in: seekerIds },
          kind: 'refund_check',
          answer: 'working_at_introduced_business',
        },
        select: { subjectId: true },
      }),
      // Selected or working through Laboura (CEO check 5 Dec 2026): the job came, so the ₹499 is
      // earned even if his status was not moved to "placed".
      this.prisma.placement.findMany({
        where: { jobSeekerId: { in: seekerIds }, status: { in: [...SELECTED_OR_WORKING] } },
        select: { jobSeekerId: true, createdAt: true },
      }),
    ]);
    const hitSet = new Set(hits.map((h) => h.jobSeekerId));
    const bypassSet = new Set(bypassFlags.map((f) => f.subjectId));
    const bypassFollowUpSet = new Set(bypassFollowUps.map((t) => t.subjectId));

    // Every ₹499 of each seeker in time order: a cycle runs from one payment to the next.
    const bySeeker = new Map<string, typeof payments>();
    for (const payment of payments) {
      const list = bySeeker.get(payment.jobSeekerId!) ?? [];
      list.push(payment);
      bySeeker.set(payment.jobSeekerId!, list);
    }

    const items: ClassifiedPayment[] = [];
    for (const [seekerId, list] of bySeeker) {
      list.sort((a, b) => this.receivedAt(a).getTime() - this.receivedAt(b).getTime());
      list.forEach((payment, index) => {
        const isLatest = index === list.length - 1;
        // The seeker's own record is authoritative for the current guarantee's start.
        const start = isLatest && payment.jobSeeker?.paymentReceivedAt
          ? payment.jobSeeker.paymentReceivedAt
          : this.receivedAt(payment);
        const cycleEnd = isLatest ? null : this.receivedAt(list[index + 1]);
        const refundedThisCycle = refunds.some(
          (refund) =>
            refund.jobSeekerId === seekerId &&
            refund.createdAt >= start &&
            (cycleEnd === null || refund.createdAt < cycleEnd),
        );
        const selectedThisCycle = (livePlacements ?? []).some(
          (p) => p.jobSeekerId === seekerId && p.createdAt >= start && (cycleEnd === null || p.createdAt < cycleEnd),
        );
        const withdrawnAfterPaying = withdrawn.some(
          (consent) => consent.subjectId === seekerId && consent.withdrawnAt !== null && consent.withdrawnAt >= start,
        );
        const result: ExposureResult = classifyActivationPayment(
          {
            code: payment.jobSeeker?.code ?? payment.code,
            amountPaise: payment.amount,
            receivedAt: start,
            // Rev 211: the current guarantee counts from guaranteeStartsAt (paid AND ID passed), null while waiting for the ID.
            guaranteeStartsAt: isLatest ? payment.jobSeeker?.guaranteeStartsAt ?? null : start,
            isLatestActivation: isLatest,
            refundedThisCycle,
            seekerStatus: selectedThisCycle ? 'placed' : payment.jobSeeker?.status ?? 'lead',
            hasForfeitingHit: hitSet.has(seekerId),
            hasWithdrawnEssentialConsent: withdrawnAfterPaying,
            hasOpenBypassFlag: bypassSet.has(seekerId),
            hasWorkingAtIntroducedBusinessFollowUp: bypassFollowUpSet.has(seekerId),
            guaranteeDays: policy.jobSeekerGuaranteeDays,
          },
          now,
        );
        const receivedAt = this.receivedAt(payment);
        items.push({
          receivedAt,
          row: {
            paymentCode: payment.code,
            type: 'activation',
            subjectCode: payment.jobSeeker?.code ?? null,
            amountPaise: payment.amount,
            receivedAt: receivedAt.toISOString(),
            state: result.state,
            guaranteeEndsAt: result.guaranteeEndsAt?.toISOString() ?? null,
          },
        });
      });
    }
    return items;
  }

  /**
   * The business ₹499 first hire (owner, 4 Dec 2026): it could go back while its first-hire window
   * is open (no one selected within firstHireRefundDays of the payment → refunded in full, unless
   * the business turned down firstHireRefundTurnDowns people). Refunded once a refund is raised;
   * refund due once the window ended with none selected; otherwise safely earned. A ₹499 recorded
   * as paid outside the app has no refund rule (FirstHireService), so it is safely earned.
   */
  private async firstHireItems(now: Date, chainStates: Map<string, ExposureResult> = new Map()): Promise<ClassifiedPayment[]> {
    const policy = await this.pricingService.current();
    const payments = await this.prisma.payment.findMany({
      where: { type: 'first_hire_fee', status: { in: [...RECEIVED_PAYMENT_STATUSES] }, businessId: { not: null } },
      select: { code: true, amount: true, confirmedAt: true, paidAt: true, createdAt: true, businessId: true, confirmedBy: true, laterVacancy: true, business: { select: { code: true } } },
    });
    if (payments.length === 0) return [];
    const businessIds = [...new Set(payments.map((p) => p.businessId!))];
    const later = payments.filter((p) => p.laterVacancy).sort((a, b) => this.receivedAt(a).getTime() - this.receivedAt(b).getTime());
    const [selections, refunds, turnDowns, guaranteed, laterHires] = await Promise.all([
      this.prisma.placement.groupBy({ by: ['businessId'], where: { businessId: { in: businessIds }, status: { not: 'cancelled' } }, _count: { _all: true } }),
      this.prisma.payment.findMany({
        where: { type: 'refund', refundKind: 'first_hire_unfilled', businessId: { in: businessIds }, status: { in: [...LIVE_REFUND_STATUSES] } },
        select: { businessId: true },
      }),
      this.prisma.interview.findMany({ where: { businessId: { in: businessIds }, result: 'not_selected' }, select: { businessId: true, resultRecordedAt: true } }),
      // A first hire on the guarantee (chosen at selection or added later): its fee, the refund
      // basis of a 100% refund, includes the ₹499 (placementFee; firstHireCreditPaise is the ₹499).
      this.prisma.placement.findMany({
        where: { businessId: { in: businessIds }, firstHirePlan: { in: ['guarantee', 'full_at_selection'] }, firstHireCreditPaise: { gt: 0 } },
        select: { id: true, businessId: true, rootPlacementId: true },
      }),
      // Hires after the first that used an upfront ₹499 (owner, 31 Dec 2026): used oldest first, as at selection.
      later.length
        ? this.prisma.placement.findMany({
          where: { businessId: { in: later.map((p) => p.businessId!) }, firstHirePlan: null, appPositionId: null, replacementNumber: 0, status: { not: 'cancelled' }, firstHireCreditPaise: { gt: 0 } },
          orderBy: { createdAt: 'asc' },
          select: { id: true, businessId: true },
        })
        : [],
    ]);
    const laterChain = new Map(
      later.map((p) => {
        const mine = later.filter((x) => x.businessId === p.businessId);
        const hire = laterHires.filter((h) => h.businessId === p.businessId)[mine.indexOf(p)];
        return [p.code, hire ? chainStates.get(hire.id) ?? null : null] as const;
      }),
    );
    const guaranteeChain = new Map<string, ExposureResult>();
    for (const p of guaranteed ?? []) {
      const state = chainStates.get(p.rootPlacementId ?? p.id);
      if (state) guaranteeChain.set(p.businessId, state);
    }
    const selected = new Set(selections.filter((g) => g._count._all > 0).map((g) => g.businessId));
    const refunded = new Set(refunds.map((r) => r.businessId));
    const dayMs = 24 * 60 * 60 * 1000;
    return payments.map((payment) => {
      const receivedAt = this.receivedAt(payment);
      const businessId = payment.businessId!;
      const windowEnds = new Date(receivedAt.getTime() + policy.firstHireRefundDays * dayMs);
      let state: GuaranteeState;
      let guaranteeEndsAt: Date | null = payment.confirmedBy === 'recorded_outside' ? null : windowEnds;
      const chain = guaranteeChain.get(businessId);
      if (payment.laterVacancy) {
        // Part of that hire's 15%, so it follows its guarantee; not used by a hire yet, it is not earned.
        const own = laterChain.get(payment.code);
        state = own?.state ?? 'under_guarantee';
        guaranteeEndsAt = own?.guaranteeEndsAt ?? null;
      } else if (refunded.has(businessId)) state = 'refunded';
      else if (chain) {
        // CEO check 5 Dec: the ₹499 is part of the guaranteed fee, so it could go back with it.
        state = chain.state;
        guaranteeEndsAt = chain.guaranteeEndsAt;
      }
      else if (payment.confirmedBy === 'recorded_outside' || selected.has(businessId)) state = 'safely_earned';
      else if (now.getTime() < windowEnds.getTime()) state = 'under_guarantee';
      else {
        const turned = turnDowns.filter((t) => t.businessId === businessId && t.resultRecordedAt && t.resultRecordedAt >= receivedAt).length;
        state = firstHireRefundDue({ paidAt: receivedAt, now, refundDays: policy.firstHireRefundDays, turnDownLimit: policy.firstHireRefundTurnDowns, turnDowns: turned, anySelection: false })
          ? 'refund_due'
          : 'safely_earned';
      }
      return {
        receivedAt,
        row: {
          paymentCode: payment.code,
          type: 'first_hire' as const,
          subjectCode: payment.business?.code ?? null,
          amountPaise: payment.amount,
          receivedAt: receivedAt.toISOString(),
          state,
          guaranteeEndsAt: guaranteeEndsAt?.toISOString() ?? null,
        },
      };
    });
  }

  private async placementFeeItems(now: Date, chainStates: Map<string, ExposureResult> = new Map()): Promise<ClassifiedPayment[]> {
    const policy = await this.pricingService.current();
    const payments = await this.prisma.payment.findMany({
      // M4 (rev 178): a paid salary difference (D3) is refunded with the fee, so it is exposed with its chain too.
      // A ₹499 first hire that added the guarantee (1 Dec 2026) pays the rest of the fee on its first placement,
      // which a 100% refund returns: it is under the same 60-day guarantee (audit 4 Dec 2026).
      where: { type: { in: ['placement_fee', 'replacement_upgrade', 'guarantee_upgrade'] }, status: { in: [...RECEIVED_PAYMENT_STATUSES] }, placementId: { not: null } },
      select: {
        code: true, amount: true, confirmedAt: true, paidAt: true, createdAt: true, placementId: true,
        placement: { select: { id: true, code: true, rootPlacementId: true } },
      },
    });
    if (payments.length === 0) return [];
    const rootIds = [...new Set(payments.map((p) => p.placement?.rootPlacementId ?? p.placementId!))];
    const chainRows = await this.prisma.placement.findMany({
      where: { OR: [{ id: { in: rootIds } }, { rootPlacementId: { in: rootIds } }] },
      select: {
        id: true, code: true, status: true, placementFee: true, joinedDate: true, rootPlacementId: true, salaryUpgradeDifferencePaise: true, paidAt: true,
        dropoutReportedAt: true, guaranteeEndedReason: true,
        business: { select: { suspendedAt: true, suspendedUntil: true } },
        replacementClaims: { select: { decision: true, reportedAt: true, decidedAt: true, searchPausedAt: true, searchPausedSeconds: true } },
        replacementCandidates: { select: { status: true } },
      },
    });
    const chainIds = chainRows.map((row) => row.id);
    const refunds = chainIds.length
      ? await this.prisma.payment.findMany({
          where: { type: 'refund', placementId: { in: chainIds }, status: { in: [...LIVE_REFUND_STATUSES] } },
          select: { placementId: true },
        })
      : [];
    const refundedPlacements = new Set(refunds.map((r) => r.placementId));

    const items: ClassifiedPayment[] = [];
    for (const payment of payments) {
      const rootId = payment.placement?.rootPlacementId ?? payment.placementId!;
      const root = chainRows.find((row) => row.id === rootId);
      const receivedAt = this.receivedAt(payment);
      let result: ExposureResult;
      if (!root) {
        result = { state: 'under_guarantee', guaranteeEndsAt: null };
      } else {
        const chainRaw = chainRows.filter((row) => row.id === rootId || row.rootPlacementId === rootId);
        const chain: ChainPlacement[] = chainRaw.map((row) => ({
          id: row.id,
          code: row.code,
          status: row.status,
          placementFee: row.placementFee,
          salaryDifferencePaid: row.salaryUpgradeDifferencePaise !== null && row.paidAt !== null && row.status !== 'cancelled',
          dropoutReportedAt: row.dropoutReportedAt,
          guaranteeEndedReason: row.guaranteeEndedReason,
          claims: row.replacementClaims,
          replacementCandidates: row.replacementCandidates,
        }));
        result = classifyPlacementFeePayment(
          {
            root: {
              code: root.code,
              joinedDate: root.joinedDate,
              guaranteeEndedReason: root.guaranteeEndedReason,
              status: root.status,
            },
            chain,
            refunded: chainRaw.some((row) => refundedPlacements.has(row.id)),
            business: root.business,
            windowDays: policy.replacementWindowDays,
            searchDays: policy.replacementSearchDays,
          },
          now,
        );
      }
      chainStates.set(rootId, result);
      // A ₹0 request "covered by the ₹499" is no money received: the ₹499 itself is counted once.
      if (payment.amount === 0) continue;
      items.push({
        receivedAt,
        row: {
          paymentCode: payment.code,
          type: 'placement_fee',
          subjectCode: payment.placement?.code ?? null,
          amountPaise: payment.amount,
          receivedAt: receivedAt.toISOString(),
          state: result.state,
          guaranteeEndsAt: result.guaranteeEndsAt?.toISOString() ?? null,
        },
      });
    }
    return items;
  }
}

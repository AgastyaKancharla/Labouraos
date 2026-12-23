import { OwnTeam } from '../../common/rbac/own-team';
import { paidInTotalPaise } from '../../common/money/two-part-fee';
import { chainRefundsByRoot } from '../placement/chain-refund';
import { claimPausedMs, claimRefundPause } from '../placement/claim-clock';
import { LIVE_REFUND_STATUSES, isCurrentGuaranteeRefund } from '../../common/money/current-guarantee-refund';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { refundGuaranteeDeadline, toRupees } from '../../common/money/money';
import { evaluatePlacementRefundEligibility } from '../placement/placement-refund-eligibility';
import { PricingService } from '../pricing/pricing.service';
import { primaryJobSeekerTrade } from '../job-seeker/job-seeker-legacy-read';
import { OFFER_STATUSES } from '../refund-priority/refund-priority.rules';

export interface MoneyAtRiskRow {
  type: 'job_seeker' | 'placement';
  id: string;
  code: string;
  city: string;
  /** CEO (and the system) only: everyone else gets counts, never rupees. */
  amountPaise?: number;
  amountRupees?: number;
  daysRemaining: number;
  deadline: string; // ISO date string
  staffId: string | null;
  staffName?: string | null;
  staffCode?: string | null;
  details: {
    name?: string;
    phone?: string;
    tradeSkill?: string;
    dropoutReportedAt?: string;
    businessName?: string;
    placementFee?: number;
    claimDecidedAt?: string;
  };
}

export interface MoneyAtRiskResult {
  scope: 'agent' | 'team' | 'city';
  actorId: string;
  asOf: string;
  /** True for agents, Team Leads and Managers: the answer has no rupee or paise field at all. */
  countsOnly: boolean;
  totalAtRiskPaise?: number;
  totalAtRiskRupees?: number;
  candidatesCount: number;
  candidatesAtRiskPaise?: number;
  placementsCount: number;
  placementsAtRiskPaise?: number;
  rows: MoneyAtRiskRow[];
}

/**
 * Who sees money at risk in rupees. Guide (11 Nov, 9:34 PM): call and field agents
 * see money at risk as counts only, never rupees; the Team Lead portal shows no
 * rupees; Managers see no money at all. Finance is refused this endpoint (targets).
 */
export const MONEY_AT_RISK_RUPEE_ROLES: ReadonlySet<string> = new Set(['ceo', 'finance']);

/** The same answer with every rupee and paise figure removed: counts, days and deadlines stay. */
export function moneyAtRiskCountsOnly(result: MoneyAtRiskResult): MoneyAtRiskResult {
  return {
    scope: result.scope,
    actorId: result.actorId,
    asOf: result.asOf,
    countsOnly: true,
    candidatesCount: result.candidatesCount,
    placementsCount: result.placementsCount,
    rows: result.rows.map((row) => {
      const out: MoneyAtRiskRow = { ...row, details: { ...row.details } };
      delete out.amountPaise;
      delete out.amountRupees;
      delete out.details.placementFee;
      return out;
    }),
  };
}

/**
 * Money at Risk Service (Phase 6.7 Task 5)
 *
 * SPECIFICATION & ARCHITECTURAL RATIONALE:
 *
 * 1. ONE RUPEE FIGURE:
 *    `(₹499 × active candidates approaching their day-30 deadline) + (placement fee × open replacement vacancies approaching their day-15 deadline)`
 *    Stored and computed in integer paise throughout (AGENTS.md §2 rule 1).
 *
 * 2. MONEY AT RISK IS APPROACHING ONLY (CRITICAL BOUNDARY):
 *    Anything already past its deadline is already owed and belongs on `GET /refunds/due` —
 *    it is lost money, not money at risk. Money at risk strictly measures active candidates
 *    and dropped placements that are still INSIDE their guarantee windows, but approaching
 *    expiration (`now < deadline`). This guarantees a CEO or Manager never sees the same rupee
 *    counted twice across the two screens.
 *
 * 3. REUSE OF SHARED ELIGIBILITY LOGIC:
 *    Reuses the exact domain criteria from Phase 6.5 (`job-seeker-refund-eligibility.ts` and
 *    `placement-refund-eligibility.ts`):
 *    - Job Seekers: ₹499 paid, status not 'placed' or 'deactivated', no 'offer_rejected' hit,
 *      no existing refund payment.
 *    - Placements: status 'dropped_out', accepted replacement claim, no accepted replacement candidate,
 *      no existing refund payment, and uses evaluatePlacementRefundEligibility() counting from the
 *      dropout report (claim.reportedAt), as the guide's 15-day rule says.
 *
 * 4. WINDOW FROM SETTINGS (Phase 21 Task 7):
 *    Both lists use `refundPriorityWindowDays` from the pricing policy (default 15):
 *    - Candidates: paid, 30-day guarantee running out within the window, no
 *      suitable offer yet (no interview booked since paying, cancelled ones aside).
 *    - Placements: refund due within the window, no replacement found.
 *
 * 5. LIVE COMPUTATION, NEVER STORED:
 *    Computed fresh on every request; never stored in columns.
 */
@Injectable()
export class MoneyAtRiskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricingService: PricingService,
  ) {}

  /**
   * Retrieves all money at risk scoped by caller role (agent, team, or city-wide).
   *
   * @param targetStaffId Optional filter for a specific staff member
   * @param actor Authenticated user JWT payload
   * @param now Injectable time parameter for clock mocking
   */
  async getMoneyAtRisk(
    targetStaffId?: string,
    actor?: JwtPayload,
    now: Date = new Date(),
  ): Promise<MoneyAtRiskResult> {
    let resolvedScope: 'agent' | 'team' | 'city' = 'city';
    let filterStaffIds: string[] | null = null;

    const policy = await this.pricingService.current();
    const guaranteeDays = policy.jobSeekerGuaranteeDays;
    const replacementSearchDays = policy.replacementSearchDays;
    const windowDays = policy.refundPriorityWindowDays;

    // 1. Server-side RBAC scoping
    if (actor) {
      if (actor.role === 'finance') {
        throw new ForbiddenException(
          'Access denied: finance cannot access targets or performance metrics',
        );
      }

      if (actor.role === 'call_agent' || actor.role === 'field_agent') {
        const effectiveId = targetStaffId === 'me' || !targetStaffId ? actor.sub : targetStaffId;
        if (effectiveId !== actor.sub) {
          throw new ForbiddenException(
            'Access denied: can only access your own money at risk',
          );
        }
        resolvedScope = 'agent';
        filterStaffIds = [actor.sub];
      } else if (actor.role === 'team_lead') {
        // Find team members
        const teamMemberIds = (await new OwnTeam(this.prisma).memberIds(actor.sub)).filter((id) => id !== actor.sub);

        if (targetStaffId && targetStaffId !== 'me') {
          if (!teamMemberIds.includes(targetStaffId)) {
            throw new ForbiddenException(
              `Access denied: staff '${targetStaffId}' is not part of your team`,
            );
          }
          resolvedScope = 'agent';
          filterStaffIds = [targetStaffId];
        } else {
          resolvedScope = 'team';
          filterStaffIds = teamMemberIds;
        }
      } else {
        // CEO or Manager
        if (targetStaffId && targetStaffId !== 'me') {
          const staff = await this.prisma.staff.findUnique({
            where: { id: targetStaffId },
          });
          if (!staff) {
            throw new NotFoundException(`Staff '${targetStaffId}' not found`);
          }
          resolvedScope = 'agent';
          filterStaffIds = [targetStaffId];
        } else {
          resolvedScope = 'city';
          filterStaffIds = null;
        }
      }
    }

    // --- 2. CANDIDATES AT RISK ---
    // Candidates who paid activation fee, not placed, not deactivated, approaching 30-day deadline
    // Rev 211: only someone whose 30 days run (paid AND ID passed) can come close to a day-30 refund.
    const candidateWhere: Record<string, unknown> = {
      status: { notIn: ['placed', 'deactivated', 'closed', 'refunded'] },
      paymentReceivedAt: { not: null },
      guaranteeStartsAt: { not: null },
    };
    if (filterStaffIds !== null) {
      candidateWhere.registeredByStaffId = { in: filterStaffIds };
    }

    const candidates = await this.prisma.jobSeeker.findMany({
      where: candidateWhere,
      select: {
        id: true,
        code: true,
        city: true,
        name: true,
        phone: true,
        trades: { select: { trade: true, isPrimary: true } },
        paymentReceivedAt: true,
        guaranteeStartsAt: true,
        status: true,
        registeredByStaffId: true,
        registeredBy: {
          select: { id: true, code: true, name: true },
        },
      },
    });

    let rejectedCandidateIdSet = new Set<string>();
    const refundedCandidateIdSet = new Set<string>();
    const offeredSince = new Map<string, Date[]>();
    const candidatePaymentMap = new Map<string, number>();

    if (candidates.length > 0) {
      const candidateIds = candidates.map((c) => c.id);

      const rejectedHits = await this.prisma.jobSeekerHit.findMany({
        where: {
          jobSeekerId: { in: candidateIds },
          reason: { in: ['offer_declined', 'offer_no_reply', 'interview_no_show', 'offer_rejected'] },
          reversedAt: null,
          supersededAt: null,
        },
        select: { jobSeekerId: true },
      });
      rejectedCandidateIdSet = new Set(rejectedHits.map((h) => h.jobSeekerId));

      // A suitable offer made since paying: no longer close to a refund.
      const offers = await this.prisma.interview.findMany({
        where: { jobSeekerId: { in: candidateIds }, status: { in: OFFER_STATUSES } },
        select: { jobSeekerId: true, offerSentAt: true },
      });
      for (const offer of offers) {
        offeredSince.set(offer.jobSeekerId, [...(offeredSince.get(offer.jobSeekerId) ?? []), offer.offerSentAt]);
      }

      // Query candidate payments (refunds and activations) in a single set-based query
      const paidAtById = new Map(candidates.map((c) => [c.id, c.paymentReceivedAt]));
      const candidatePayments = await this.prisma.payment.findMany({
        where: {
          jobSeekerId: { in: candidateIds },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      // His latest paid ₹499 first (payments come newest first), then the refunds:
      // only a refund of that ₹499 counts (current guarantee).
      const latestPaidId = new Map<string, string>();
      for (const p of candidatePayments) {
        if (
          p.jobSeekerId &&
          (p.type === 'activation' || p.type === 'reactivation') &&
          (!p.status || ['completed', 'succeeded'].includes(p.status)) &&
          !candidatePaymentMap.has(p.jobSeekerId)
        ) {
          candidatePaymentMap.set(p.jobSeekerId, paidInTotalPaise(p, candidatePayments));
          latestPaidId.set(p.jobSeekerId, p.id);
        }
      }
      for (const p of candidatePayments) {
        if (!p.jobSeekerId) continue;
        const isRefund =
          !p.type ||
          (p.type === 'refund' && (!p.status || (LIVE_REFUND_STATUSES as readonly string[]).includes(p.status)));
        if (
          isRefund &&
          isCurrentGuaranteeRefund(p, {
            latestPaidActivationId: latestPaidId.get(p.jobSeekerId) ?? null,
            paymentReceivedAt: paidAtById.get(p.jobSeekerId) ?? null,
          })
        ) {
          refundedCandidateIdSet.add(p.jobSeekerId);
        }
      }
    }

    const candidateRows: MoneyAtRiskRow[] = [];

    for (const c of candidates) {
      if (!c.paymentReceivedAt || !c.guaranteeStartsAt) continue;
      // Disqualifiers from shared eligibility
      if (c.status === 'placed' || c.status === 'deactivated' || c.status === 'closed' || c.status === 'refunded') continue;
      if (rejectedCandidateIdSet.has(c.id)) continue;
      if (refundedCandidateIdSet.has(c.id)) continue;
      // A suitable offer made since paying (his "has paid" moment: offers only come once the 30 days run).
      const paidAt = c.paymentReceivedAt;
      if ((offeredSince.get(c.id) ?? []).some((sentAt) => sentAt >= paidAt)) continue;

      const deadline = refundGuaranteeDeadline(c.guaranteeStartsAt, guaranteeDays);
      const diffMs = deadline.getTime() - now.getTime();

      // APPROACHING ONLY RULE: If deadline already passed (diffMs <= 0), it is owed/lost money on /refunds/due
      if (diffMs <= 0) continue;

      const daysRemaining = Math.ceil(diffMs / (24 * 60 * 60 * 1000));

      if (daysRemaining <= windowDays && daysRemaining > 0) {
        const storedPaid = candidatePaymentMap.get(c.id);
        const amountPaise = storedPaid !== undefined ? storedPaid : policy.activationFeePaise;
        const amountRupees = toRupees(amountPaise);
        candidateRows.push({
          type: 'job_seeker',
          id: c.id,
          code: c.code,
          city: c.city,
          amountPaise,
          amountRupees,
          daysRemaining,
          deadline: deadline.toISOString(),
          staffId: c.registeredByStaffId,
          staffName: c.registeredBy?.name ?? null,
          staffCode: c.registeredBy?.code ?? null,
          details: {
            name: c.name,
            phone: c.phone,
            tradeSkill: primaryJobSeekerTrade(c) ?? '',
          },
        });
      }
    }

    // --- 3. PLACEMENTS AT RISK ---
    // Dropped-out placements with accepted replacement claims approaching 15-day deadline from decidedAt
    const claimWhere: Record<string, unknown> = {
      decision: 'accepted',
      decidedAt: { not: null },
    };
    if (filterStaffIds !== null) {
      claimWhere.placement = { createdByStaffId: { in: filterStaffIds } };
    }

    const acceptedClaims = await this.prisma.replacementClaim.findMany({
      where: claimWhere,
      include: {
        placement: {
          include: {
            replacementCandidates: {
              select: { status: true },
            },
            business: {
              select: { name: true, suspendedAt: true, suspendedUntil: true },
            },
            jobSeeker: {
              select: { name: true, phone: true },
            },
            createdBy: {
              select: { id: true, code: true, name: true },
            },
          },
        },
      },
      orderBy: { decidedAt: 'desc' },
    });

    const placementIds = acceptedClaims
      .map((c) => c.placement?.id)
      .filter((id): id is string => Boolean(id));
    const rootPlacementIds = acceptedClaims
      .map((c) => c.placement?.rootPlacementId)
      .filter((id): id is string => Boolean(id));
    const allPlacementIds = Array.from(new Set([...placementIds, ...rootPlacementIds]));

    let refundedPlacementIdSet = new Set<string>();
    // M4 (rev 178): the amount at risk is the chain's refund — the first placement's fee plus every
    // salary difference paid (chain-refund.ts), never a replacement row's own amount.
    const chainRefunds = await chainRefundsByRoot(this.prisma, acceptedClaims.map((c) => c.placement?.rootPlacementId ?? c.placement?.id ?? '').filter(Boolean));

    if (allPlacementIds.length > 0) {
      const existingPlacementRefunds = await this.prisma.payment.findMany({
        where: {
          placementId: { in: allPlacementIds },
          type: 'refund',
          status: { in: ['pending', 'approved', 'processing', 'completed', 'succeeded'] },
        },
        select: { placementId: true },
      });
      refundedPlacementIdSet = new Set(existingPlacementRefunds.map((p) => p.placementId!));
    }

    const seenPlacementIds = new Set<string>();
    const placementRows: MoneyAtRiskRow[] = [];

    for (const claim of acceptedClaims) {
      const pl = claim.placement;
      if (!pl || seenPlacementIds.has(pl.id)) continue;
      seenPlacementIds.add(pl.id);

      const rootId = pl.rootPlacementId ?? pl.id;
      const feePaise = chainRefunds.get(rootId)?.feePaise ?? pl.placementFee;
      const hasAcceptedReplacement = pl.replacementCandidates.some(
        (rc) => rc.status === 'accepted',
      );

      const hasExistingRefund =
        refundedPlacementIdSet.has(pl.id) || refundedPlacementIdSet.has(rootId);

      const eligibilityResult = evaluatePlacementRefundEligibility(
        {
          code: pl.code,
          status: pl.status,
          hasAcceptedReplacement,
          claimAcceptedAt: claim.decidedAt,
          // The 15-day clock starts at the dropout report, not the claim decision.
          dropoutReportedAt: claim.reportedAt ?? pl.dropoutReportedAt,
          placementFee: feePaise,
          hasExistingRefund,
          // M10: the clock stands still while the business is suspended.
          ...claimRefundPause(claim, pl.business, now),
          searchDays: replacementSearchDays,
          guaranteeEndedReason: pl.guaranteeEndedReason,
        },
        now,
      );

      // If already eligible (15 days have passed), it is owed/lost money on /refunds/due
      if (eligibilityResult.eligible) {
        continue;
      }

      // If ineligible for any reason other than searchDays window still elapsing, skip
      if (
        !eligibilityResult.ineligibleReason?.startsWith(
          `Refund is not payable before ${replacementSearchDays} days have elapsed`,
        )
      ) {
        continue;
      }

      const daysElapsed = eligibilityResult.daysElapsed;
      const daysRemaining = replacementSearchDays - daysElapsed;

      // APPROACHING ONLY RULE: If search window has elapsed (daysRemaining <= 0), it is owed on /refunds/due
      if (daysRemaining <= 0) continue;

      if (daysRemaining <= windowDays) {
        const clockStart = (claim.reportedAt ?? pl.dropoutReportedAt ?? claim.decidedAt)!;
        const deadlineDate = new Date(
          clockStart.getTime() + replacementSearchDays * 24 * 60 * 60 * 1000 + claimPausedMs(claim, pl.business, now),
        );

        placementRows.push({
          type: 'placement',
          id: pl.id,
          code: pl.code,
          city: pl.city,
          amountPaise: feePaise,
          amountRupees: feePaise / 100,
          daysRemaining,
          deadline: deadlineDate.toISOString(),
          staffId: pl.createdByStaffId,
          staffName: pl.createdBy?.name ?? null,
          staffCode: pl.createdBy?.code ?? null,
          details: {
            businessName: pl.business.name,
            dropoutReportedAt: pl.dropoutReportedAt ? pl.dropoutReportedAt.toISOString() : undefined,
            placementFee: feePaise,
            claimDecidedAt: claim.decidedAt!.toISOString(),
          },
        });
      }
    }

    // --- 4. MERGE & SORT SOONEST-DEADLINE FIRST ---
    const allRows = [...candidateRows, ...placementRows];

    allRows.sort((a, b) => {
      // Soonest-deadline first (lowest daysRemaining first)
      if (a.daysRemaining !== b.daysRemaining) {
        return a.daysRemaining - b.daysRemaining;
      }
      // Earlier deadline date first
      const timeDiff = new Date(a.deadline).getTime() - new Date(b.deadline).getTime();
      if (timeDiff !== 0) return timeDiff;
      return a.code.localeCompare(b.code);
    });

    const candidatesAtRiskPaise = candidateRows.reduce((acc, r) => acc + (r.amountPaise ?? 0), 0);
    const placementsAtRiskPaise = placementRows.reduce((acc, r) => acc + (r.amountPaise ?? 0), 0);
    const totalAtRiskPaise = candidatesAtRiskPaise + placementsAtRiskPaise;

    const result: MoneyAtRiskResult = {
      scope: resolvedScope,
      actorId: actor?.sub ?? 'system',
      asOf: now.toISOString(),
      countsOnly: false,
      totalAtRiskPaise,
      totalAtRiskRupees: totalAtRiskPaise / 100,
      candidatesCount: candidateRows.length,
      candidatesAtRiskPaise,
      placementsCount: placementRows.length,
      placementsAtRiskPaise,
      rows: allRows,
    };
    // Agents and Team Leads (and Managers) get counts only, never rupees.
    if (actor && !MONEY_AT_RISK_RUPEE_ROLES.has(actor.role)) {
      return moneyAtRiskCountsOnly(result);
    }
    return result;
  }
}

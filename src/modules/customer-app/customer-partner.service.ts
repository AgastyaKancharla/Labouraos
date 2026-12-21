import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { firstName } from '../customer-account/customer-account.service';
import { financialYear } from '../finance/finance-rules';
import { PricingService } from '../pricing/pricing.service';
import { CustomerPaymentsService } from './customer-payments.service';
import { DROPPED_PAYOUT_STATUSES, earningStatus, type EarningStatus } from './partner-earning-status';

const PAID_STATUSES = ['succeeded', 'completed'];
const DROPPED_PAYOUT = DROPPED_PAYOUT_STATUSES;
/** Job seekers who left the service without joining a job. */
const ENDED_STATUSES = ['deactivated', 'closed', 'refunded', 'banned'];

export type ReferralStage = 'lead_sent' | 'registered' | 'paid' | 'interview' | 'joined' | 'not_joined';
export type { EarningStatus };

function last4(value: string | null | undefined): string | null {
  const clean = value?.replace(/\s/g, '') ?? '';
  return clean.length >= 4 ? clean.slice(-4) : null;
}

/** What happens next for one referred person (a key the app translates). */
function nextFor(stage: ReferralStage): string | null {
  switch (stage) {
    case 'lead_sent': return 'team_will_call';
    case 'registered': return 'waiting_for_payment';
    case 'paid': return 'finding_interview';
    case 'interview': return 'waiting_for_job';
    default: return null;
  }
}

/**
 * Customer app v3 (owner, 6 Dec 2026): a referral partner's "My referrals" (every person he brought,
 * as a step tracker: lead sent → registered → paid → interview → joined) and "Earnings" (₹150 —
 * PricingPolicy.referralPayoutPaise — per person who joins, due / approved / paid, the year's total,
 * and his payout details). First names only: never a phone, surname or workplace (decided,
 * question 18). A lead that became a registration shows once, as the person.
 */
@Injectable()
export class CustomerPartnerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly scope: CustomerScopeService,
    private readonly pricing: PricingService,
    private readonly payments: CustomerPaymentsService,
  ) {}

  /** GET /me/profiles/:profileId/referrals */
  async referrals(accountId: string, profileId: string) {
    const profile = await this.scope.profile(accountId, profileId, 'referral');
    const referralId = profile.referralId!;
    const [people, leads, payouts] = await Promise.all([
      this.prisma.jobSeeker.findMany({
        where: { referredById: referralId, anonymisedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: {
          id: true, name: true, status: true, createdAt: true, paymentReceivedAt: true,
          interviews: { where: { status: { in: ['confirmed', 'completed', 'no_result'] } }, select: { id: true }, take: 1 },
          placements: { where: { joinedDate: { not: null } }, orderBy: { joinedDate: 'desc' }, select: { joinedDate: true }, take: 1 },
        },
      }),
      this.prisma.customerReferralLead.findMany({
        where: { referralId, status: { not: 'registered' } },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: { id: true, name: true, kind: true, status: true, createdAt: true },
      }),
      this.prisma.payment.findMany({
        where: { referralId, type: 'referral_payout', status: { notIn: DROPPED_PAYOUT } },
        select: { jobSeekerId: true, amount: true, status: true, paidAt: true, bankUtr: true, gatewayReference: true },
      }),
    ]);
    const payoutByPerson = new Map(payouts.filter((p) => p.jobSeekerId).map((p) => [p.jobSeekerId!, p]));
    const rows = [
      ...people.map((person) => {
        const joined = person.placements[0]?.joinedDate ?? null;
        const stage: ReferralStage = joined
          ? 'joined'
          : ENDED_STATUSES.includes(person.status)
            ? 'not_joined'
            : person.interviews.length
              ? 'interview'
              : person.paymentReceivedAt
                ? 'paid'
                : 'registered';
        const payout = payoutByPerson.get(person.id);
        return {
          id: `person:${person.id}`,
          firstName: firstName(person.name),
          kind: 'job_seeker' as const,
          referredAt: person.createdAt,
          stage,
          next: nextFor(stage),
          earning: payout
            ? {
                amountPaise: payout.amount,
                status: earningStatus(payout.status),
                paidAt: PAID_STATUSES.includes(payout.status) ? payout.paidAt : null,
                referenceLast4: PAID_STATUSES.includes(payout.status) ? last4(payout.bankUtr ?? payout.gatewayReference) : null,
              }
            : null,
        };
      }),
      ...leads.map((lead) => {
        const stage: ReferralStage = lead.status === 'new' || lead.status === 'contacted' ? 'lead_sent' : 'not_joined';
        return {
          id: `lead:${lead.id}`,
          // A business lead shows its name (a shop, not a private person); a person's lead only the first name.
          firstName: lead.kind === 'business' ? lead.name : firstName(lead.name),
          kind: 'lead' as const,
          leadFor: lead.kind === 'business' ? ('staff' as const) : ('job' as const),
          referredAt: lead.createdAt,
          stage,
          next: nextFor(stage),
          earning: null,
        };
      }),
    ];
    rows.sort((a, b) => b.referredAt.getTime() - a.referredAt.getTime());
    return rows;
  }

  /** GET /me/profiles/:profileId/earnings */
  async earnings(accountId: string, profileId: string) {
    const profile = await this.scope.profile(accountId, profileId, 'referral');
    const referralId = profile.referralId!;
    const now = this.clock.now();
    const yearStart = financialYear(now).from;
    const [policy, payouts, details] = await Promise.all([
      this.pricing.current(),
      this.prisma.payment.findMany({
        where: { referralId, type: 'referral_payout', status: { notIn: DROPPED_PAYOUT } },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: {
          amount: true, status: true, paidAt: true, createdAt: true, bankUtr: true, gatewayReference: true,
          jobSeeker: { select: { name: true } },
          placement: { select: { joinedDate: true } },
        },
      }),
      this.payments.payoutDetails(profile),
    ]);
    const lines = payouts.map((p) => ({
      firstName: firstName(p.jobSeeker?.name),
      joinedOn: p.placement?.joinedDate ?? null,
      amountPaise: p.amount,
      status: earningStatus(p.status),
      paidAt: PAID_STATUSES.includes(p.status) ? p.paidAt : null,
      referenceLast4: PAID_STATUSES.includes(p.status) ? last4(p.bankUtr ?? p.gatewayReference) : null,
    }));
    const sum = (status: EarningStatus) => lines.filter((l) => l.status === status).reduce((total, l) => total + l.amountPaise, 0);
    return {
      /** What one referral who joins earns now (set by the CEO; ₹150 from 28 Nov). */
      rewardPaise: policy.referralPayoutPaise,
      duePaise: sum('due'),
      approvedPaise: sum('approved'),
      /** Refused by the bank (Finance marked it failed): not lost, paid again once his details are right. */
      failedPaise: sum('failed'),
      paidThisYearPaise: lines.filter((l) => l.status === 'paid' && l.paidAt && l.paidAt >= yearStart).reduce((t, l) => t + l.amountPaise, 0),
      lines,
      payoutDetails: details ? { type: details.type, masked: details.masked } : null,
      /** A changed UPI ID or bank account is used only after the 48-hour wait (payout rule). */
      changePendingUntil: details && details.activeFrom.getTime() > now.getTime() ? details.activeFrom : null,
      /** The waiting change can be cancelled (POST /me/profiles/:id/payout-details/cancel-change, step-up payout_details). */
      changeCancellable: Boolean(details && details.isChange && details.activeFrom.getTime() > now.getTime()),
    };
  }
}

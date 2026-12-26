import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CustomerScopeService, ScopedProfile } from '../../common/customer-auth/customer-scope.service';
import { receiptLink } from '../payment/receipt-link';
import { invoiceLink } from '../placement/invoice-link';
import { payPageTokenFor, payPageTokenHash } from '../payment/pay-page-token';
import { payerSaysPaid } from '../payment/payer-says-paid';

/** Received money (bank-confirmed or card). */
const PAID_STATUSES = ['succeeded', 'completed'];
/** Still to pay. */
const DUE_STATUSES = ['pending'];
/** Refunds: not going ahead. */
const REFUND_DROPPED = ['rejected', 'cancelled', 'reversed', 'failed'];

/** Money in from a job seeker (his ₹499). */
const JOB_SEEKER_FEE_TYPES = ['activation', 'reactivation', 'activation_balance'];
/** Money in from a business. */
const BUSINESS_FEE_TYPES = ['first_hire_fee', 'placement_fee', 'guarantee_upgrade', 'replacement_upgrade', 'position_fee'];
/** Fees billed on a placement (its invoice copy). */
const INVOICED_ON_PLACEMENT = ['placement_fee', 'replacement_upgrade'];

export type PaymentKind = 'job_seeker_fee' | 'first_hire' | 'placement_fee' | 'guarantee_upgrade' | 'replacement_upgrade' | 'position_fee';

function kindOf(type: string): PaymentKind {
  if (JOB_SEEKER_FEE_TYPES.includes(type)) return 'job_seeker_fee';
  if (type === 'first_hire_fee') return 'first_hire';
  return type as PaymentKind;
}

function last4(value: string | null | undefined): string | null {
  const clean = value?.replace(/\s/g, '') ?? '';
  return clean.length >= 4 ? clean.slice(-4) : null;
}

/**
 * Customer app v3 (owner, 6 Dec 2026): "Payments" — what this profile has to pay now, what it paid
 * (with the receipt, and the invoice copy for a placement fee) and its refunds, plus where Laboura
 * sends money back (masked). A job seeker sees his own ₹499s; a business owner (no branch) the
 * business's fees; others get 403 NOT_ALLOWED (money is owner-only, as on Home). A partner's money
 * out is on Earnings (customer-partner.service.ts); this answer carries only his payout details.
 * Receipt and invoice links are the existing signed, expiring links (security AC-5).
 */
@Injectable()
export class CustomerPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly scope: CustomerScopeService,
  ) {}

  /** GET /me/profiles/:profileId/payments */
  async payments(accountId: string, profileId: string) {
    const profile = await this.scope.profile(accountId, profileId);
    if (profile.kind === 'business') this.scope.assertBusinessOwner(profile);
    const now = this.clock.now();
    const rows = await this.rowsFor(profile);
    const due = rows
      .filter((p) => DUE_STATUSES.includes(p.status) && p.type !== 'refund')
      .map((p) => ({
        id: p.id,
        kind: kindOf(p.type),
        amountPaise: p.expectedAmountPaise ?? p.amount,
        label: p.code,
        // The pay page opens only by its own token (INF-1), and only for a request that has one.
        payPageToken: p.pageTokenHash && p.pageTokenHash === payPageTokenHash(payPageTokenFor(p.id)) ? payPageTokenFor(p.id) : null,
        // 21 Dec 2026: he says he paid (typed reference, or "I have paid" in the last 24 hours): the app shows
        // "Checking your payment" instead of a Pay button. Never proof: it stays due until the bank confirms.
        checking: payerSaysPaid(p, now),
      }));
    const paid = rows
      .filter((p) => PAID_STATUSES.includes(p.status) && p.type !== 'refund')
      .map((p) => ({
        id: p.id,
        kind: kindOf(p.type),
        amountPaise: p.amount,
        paidAt: p.confirmedAt ?? p.paidAt ?? p.updatedAt,
        method: p.method,
        referenceLast4: last4(p.bankUtr ?? p.gatewayReference),
        receiptUrl: receiptLink(p.id, now),
        invoiceUrl: p.placementId && INVOICED_ON_PLACEMENT.includes(p.type) ? invoiceLink(p.placementId, now) : null,
      }));
    const refunds = rows
      .filter((p) => p.type === 'refund' && !REFUND_DROPPED.includes(p.status))
      .map((p) => ({
        id: p.id,
        amountPaise: p.amount,
        status: PAID_STATUSES.includes(p.status) ? 'paid' : ['approved', 'processing'].includes(p.status) ? 'approved' : 'due',
        paidAt: PAID_STATUSES.includes(p.status) ? p.paidAt : null,
        referenceLast4: PAID_STATUSES.includes(p.status) ? last4(p.bankUtr ?? p.gatewayReference) : null,
      }));
    const details = await this.payoutDetails(profile);
    return {
      due,
      paid,
      refunds,
      payoutDetails: details
        ? {
          type: details.type,
          masked: details.masked,
          activeFrom: details.activeFrom,
          /** 21 Dec 2026: a change still in its 48-hour wait can be cancelled (POST .../payout-details/cancel-change). */
          changeCancellable: details.isChange && details.activeFrom.getTime() > now.getTime(),
        }
        : null,
    };
  }

  private async rowsFor(profile: ScopedProfile) {
    const select = {
      id: true, code: true, type: true, status: true, amount: true, expectedAmountPaise: true, method: true,
      paidAt: true, confirmedAt: true, updatedAt: true, bankUtr: true, gatewayReference: true, placementId: true,
      pageTokenHash: true, createdAt: true, payerUtrHint: true, payerSaidPaidAt: true,
    } as const;
    if (profile.kind === 'job_seeker') {
      return this.prisma.payment.findMany({
        where: { jobSeekerId: profile.jobSeekerId!, type: { in: [...JOB_SEEKER_FEE_TYPES, 'refund'] } },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select,
      });
    }
    if (profile.kind === 'business') {
      const businessId = profile.businessId!;
      return this.prisma.payment.findMany({
        where: {
          OR: [
            { businessId, type: { in: BUSINESS_FEE_TYPES } },
            { placement: { businessId }, type: { in: BUSINESS_FEE_TYPES } },
            // A business's refund (never a job seeker's refund on one of its placements).
            { businessId, type: 'refund', jobSeekerId: null },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select,
      });
    }
    return [];
  }

  /** Where Laboura sends this profile's money (masked), and until when a change waits (48-hour rule). */
  async payoutDetails(profile: ScopedProfile): Promise<{ type: 'upi' | 'bank'; masked: string; activeFrom: Date; isChange: boolean } | null> {
    const owner = profile.kind === 'job_seeker'
      ? { ownerType: 'job_seeker', ownerId: profile.jobSeekerId! }
      : profile.kind === 'business'
        ? { ownerType: 'business', ownerId: profile.businessId! }
        : { ownerType: 'referral', ownerId: profile.referralId! };
    const account = await this.prisma.payoutAccount.findFirst({
      where: { ownerType: owner.ownerType, ownerId: owner.ownerId, status: { not: 'superseded' } },
      orderBy: { createdAt: 'desc' },
      select: { method: true, maskedValue: true, activeFrom: true, replacedAccountId: true },
    });
    if (!account) return null;
    // isChange: these details replaced earlier ones (21 Dec 2026), so during the wait the change can be cancelled.
    return { type: account.method === 'bank' ? 'bank' : 'upi', masked: account.maskedValue, activeFrom: account.activeFrom, isChange: Boolean(account.replacedAccountId) };
  }
}

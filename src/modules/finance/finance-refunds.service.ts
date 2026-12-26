import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ID_NOT_VERIFIED_REFUND_KIND, ID_NOT_VERIFIED_REFUND_LABEL, maskedPayerPhone } from '../job-seeker/refund-id-not-verified';
import { claimClockPaused, claimPausedMs } from '../placement/claim-clock';
import { chainRefundOf, refundBasis } from '../placement/chain-refund';
import { AuditService } from '../../common/audit/audit.service';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PricingService } from '../pricing/pricing.service';
import { RefundService } from '../refund/refund.service';
import { businessRefundNeedsCeo } from '../../common/money/approval-limits';
import { LIVE_PAYOUT_STATUSES, lockSubject } from '../../common/money/one-per-subject';
import { currentGuaranteeRefundWhere, latestPaidActivations } from '../../common/money/current-guarantee-refund';
import { isRuleBasedRefund, recordRefundRejection, refundLockKey, restoreAfterCancelledRefund } from '../refund/refund-rejection';
import { RECEIVED_STATUSES, istStartOfMonth, sumPaise } from '../ceo-portal/ceo-common';
import { istDay, payoutState } from './finance-rules';

const OPEN_REFUND_STATUSES = ['pending', 'approved', 'processing', 'failed'];
const CEO_REASON_TEXT: Record<string, string> = {
  above_finance_limit: 'Over your limit · needs the CEO',
  goodwill: 'Outside the rules · needs the CEO',
  sent_by_finance: 'Needs the CEO · sent by you',
  cancel_requested: 'With the CEO · you asked to cancel it',
};

const FIRST_HIRE_UNFILLED_REFUND_KIND = 'first_hire_unfilled';
/** A position fee from the app, given back by hand (AppMeetingService.refundPosition). */
const POSITION_FEE_REFUND_KIND = 'position_fee';

/**
 * Why a raised refund is owed, for the FN-Refunds list. The ₹499 first hire refunded because
 * no one was selected in time is a business refund with no placement: it must not read as a
 * failed replacement search (audit 4 Dec 2026).
 */
export function refundWhy(
  p: { type: string; refundKind: string | null; outsideRules: boolean },
  business: boolean,
  policy: { replacementSearchDays: number; jobSeekerGuaranteeDays: number; firstHireRefundDays: number },
): string {
  if (p.type === 'duplicate_refund') return 'paid ₹499 twice';
  if (p.refundKind === ID_NOT_VERIFIED_REFUND_KIND) return ID_NOT_VERIFIED_REFUND_LABEL.toLowerCase();
  if (p.refundKind === 'bypass_charge') return 'no-bypass charge refunded by the CEO';
  if (p.outsideRules) return 'outside the rules (goodwill)';
  if (p.refundKind === FIRST_HIRE_UNFILLED_REFUND_KIND) return `first hire: no one selected within ${policy.firstHireRefundDays} days`;
  if (p.refundKind === POSITION_FEE_REFUND_KIND) return 'interview fee from the app, given back by hand';
  return business ? `no replacement in ${policy.replacementSearchDays} days` : `${policy.jobSeekerGuaranteeDays}-day guarantee ran out`;
}


export interface RefundRow {
  ref: string;
  kind: 'job_seeker' | 'business';
  subject: { id: string | null; code: string | null; name: string | null };
  placement: { id: string; code: string } | null;
  amountPaise: number;
  why: string;
  check: { eligible: boolean; text: string };
  approval: 'within_limit' | 'needs_ceo' | 'with_ceo';
  approvalText: string;
  state: 'due' | 'to_pay' | 'with_ceo' | 'failed' | 'processing';
  paymentId: string | null;
  paymentCode: string | null;
  jobSeekerId: string | null;
  placementId: string | null;
  daysOwed: number | null;
  since: string | null;
  /** NB-03 (5 Dec 2026): who receives a raised refund (for the payout details link). */
  owner?: { ownerType: 'job_seeker' | 'business'; ownerId: string } | null;
  /** NB-03: the receiver's payout details: ok, none yet, in the 48-hour wait after a change, or flagged. */
  details?: 'ok' | 'none' | 'waiting_48h' | 'flagged' | 'other_payer' | null;
  /** When the 48-hour wait ends (details = waiting_48h). */
  payableAt?: string | null;
  /** P2-05: the raised refund's own status (pending = Finance may still reject; approved = only the CEO cancels). */
  paymentStatus?: string | null;
  /** Whole days since the refund was approved (Refunds says "pay within 7 days of approval"). */
  approvedDaysAgo?: number | null;
}

/**
 * Finance's refund queue (FN-Refunds) and one refund (FN-Refund), Phase 22
 * Part B. A read over what already exists: refunds the system marks due
 * (RefundService — the same rules as the approve endpoints), refunds already
 * raised that Finance may pay, and those with the CEO. Approving and paying
 * use the existing endpoints (POST /job-seekers/:id/refund, POST
 * /placements/:id/refund, POST /finance/payouts/:id/pay), so every limit and
 * check runs there. CEO and Finance only.
 */
@Injectable()
export class FinanceRefundsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly refunds: RefundService,
    private readonly audit: AuditService,
  ) {}

  /**
   * FN-Refund "Reject": the refund is decided not owed, with a reason. Finance
   * rejects only what it may approve (a ₹499 refund the system marks due, a
   * business refund up to its limit, ₹15,000 by default); one above the limit,
   * outside the rules or with the CEO is the CEO's (guide: approval limits). A
   * raised refund payment becomes "rejected"; either way a RefundRejection
   * keeps it off the refund-due list for that guarantee. Audited.
   */
  async reject(actor: { id: string; role: string }, ref: string, reasonText: unknown, now = new Date()) {
    const reason = typeof reasonText === 'string' ? reasonText.trim() : '';
    if (!reason) throw new BadRequestException('A reason is needed to reject a refund');
    if (reason.length > 500) throw new BadRequestException('Keep the reason under 500 characters');
    const match = /^(js|pl|pay)-([0-9a-f-]{36})$/i.exec(ref);
    if (!match) throw new NotFoundException('This refund is not waiting for a decision');
    const kind = match[1].toLowerCase();
    const id = match[2];
    const policy = await this.pricing.current();
    const limit = policy.financeBusinessRefundLimitPaise;
    const isCeo = actor.role === 'ceo';

    if (kind === 'pay') return this.rejectRaised(actor, ref, id, reason, limit, now);

    // A refund the system marks due (no payment yet): it must be on the due list.
    const list = await this.list(actor.id, {}, now);
    const row = list.rows.find((r) => r.ref === ref && r.state === 'due');
    if (!row) throw new NotFoundException('This refund is not waiting for a decision');
    if (!isCeo && row.approval !== 'within_limit') {
      throw new ForbiddenException(`${row.approvalText}: rejecting it is the CEO's decision, not Finance's`);
    }
    let entityCode = row.subject.code ?? ref;
    const rejection = await this.prisma.$transaction(async (tx) => {
      if (row.kind === 'job_seeker') {
        await lockSubject(tx, refundLockKey.jobSeeker(row.jobSeekerId!));
        const seeker = await tx.jobSeeker.findUnique({ where: { id: row.jobSeekerId! }, select: { code: true, paymentReceivedAt: true } });
        entityCode = seeker?.code ?? entityCode;
        // N1: only a refund of his current guarantee counts (paying again starts a new one), as on approve.
        const latest = (await latestPaidActivations(tx, [row.jobSeekerId!])).get(row.jobSeekerId!);
        const live = await tx.payment.findFirst({
          where: currentGuaranteeRefundWhere(row.jobSeekerId!, { latestPaidActivationId: latest?.id ?? null, paymentReceivedAt: seeker?.paymentReceivedAt ?? null }),
          select: { code: true },
        });
        if (live) throw new ConflictException(`Refund ${live.code} was raised meanwhile: decide that one`);
        return recordRefundRejection(tx, { kind: 'job_seeker', jobSeekerId: row.jobSeekerId, guaranteeStartedAt: seeker?.paymentReceivedAt ?? null, placementId: null, paymentId: null, amountPaise: row.amountPaise, reason, actorId: actor.id, actorRole: actor.role, at: now });
      }
      const placement = await tx.placement.findUnique({ where: { id: row.placementId! }, select: { code: true, rootPlacementId: true } });
      const rootId = placement?.rootPlacementId ?? row.placementId!;
      await lockSubject(tx, refundLockKey.placement(rootId));
      entityCode = placement?.code ?? entityCode;
      // N1: only a rule-based refund counts (a goodwill refund leaves the guarantee as it is).
      const live = await tx.payment.findFirst({ where: { type: 'refund', outsideRules: false, placementId: { in: [row.placementId!, rootId] }, status: { in: [...LIVE_PAYOUT_STATUSES] } }, select: { code: true } });
      if (live) throw new ConflictException(`Refund ${live.code} was raised meanwhile: decide that one`);
      return recordRefundRejection(tx, { kind: 'business', jobSeekerId: null, guaranteeStartedAt: null, placementId: rootId, paymentId: null, amountPaise: row.amountPaise, reason, actorId: actor.id, actorRole: actor.role, at: now });
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'refund_rejected',
      entityType: row.kind === 'job_seeker' ? 'job_seeker' : 'placement',
      entityCode,
      before: { state: 'due', approval: row.approval },
      after: { state: 'rejected', amountPaise: row.amountPaise, payment: null, rejectionId: rejection?.id ?? null, by: actor.role },
      reason,
    });
    return { ref, status: 'rejected', amountPaise: row.amountPaise, rejectedAt: now.toISOString() };
  }

  /**
   * A raised refund payment. R1: whether it is the CEO's comes from the payment
   * itself (outside the rules, already with the CEO, or a business refund above
   * Finance's limit), whatever its status. R2: Finance rejects only a pending
   * one; an approved (or failed) refund is the CEO's to cancel, which puts the
   * job seeker or placement back as it was, with status history, in the same
   * transaction. Money already on its way is never rejected. R3: only a
   * rule-based refund leaves a RefundRejection. Runs under the refund lock.
   */
  private async rejectRaised(actor: { id: string; role: string }, ref: string, paymentId: string, reason: string, limit: number, now: Date) {
    const isCeo = actor.role === 'ceo';
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment || !['refund', 'duplicate_refund'].includes(payment.type)) throw new NotFoundException('Refund not found');
    const business = !payment.jobSeekerId && Boolean(payment.placementId || payment.businessId);
    const ceoOnly = payment.outsideRules || Boolean(payment.ceoApprovalReason) || (business && payment.amount > limit);
    if (!isCeo && ceoOnly) {
      const why = payment.outsideRules ? 'Outside the rules' : business && payment.amount > limit ? 'Over your limit' : 'With the CEO';
      throw new ForbiddenException(`${why}: rejecting it is the CEO's decision, not Finance's`);
    }
    if (payment.status === 'processing') throw new ConflictException('The money is already on its way: this refund can no longer be rejected');
    const allowed = isCeo ? ['pending', 'approved', 'failed'] : ['pending'];
    if (!allowed.includes(payment.status)) {
      if (!isCeo && ['approved', 'failed'].includes(payment.status)) {
        throw new ForbiddenException(`Refund ${payment.code} is already approved: only the CEO can cancel it`);
      }
      throw new NotFoundException('This refund is not waiting for a decision');
    }

    const placement = payment.placementId ? await this.prisma.placement.findUnique({ where: { id: payment.placementId }, select: { id: true, code: true, rootPlacementId: true } }) : null;
    const rootId = placement ? (placement.rootPlacementId ?? placement.id) : null;
    const lockKey = payment.jobSeekerId ? refundLockKey.jobSeeker(payment.jobSeekerId) : rootId ? refundLockKey.placement(rootId) : `refund:payment:${payment.id}`;
    const ruleBased = isRuleBasedRefund(payment);

    const result = await this.prisma.$transaction(async (tx) => {
      await lockSubject(tx, lockKey);
      const current = await tx.payment.findUniqueOrThrow({ where: { id: payment.id }, select: { status: true } });
      if (!allowed.includes(current.status)) throw new ConflictException(`Refund ${payment.code} has already been decided`);
      const claimed = await tx.payment.updateMany({ where: { id: payment.id, status: current.status }, data: { status: 'rejected' } });
      if (claimed.count !== 1) throw new ConflictException(`Refund ${payment.code} has already been decided`);
      const cancelled = current.status !== 'pending';
      await recordStatusChange(tx, {
        subjectType: 'payment',
        subjectId: payment.id,
        fromStatus: current.status,
        toStatus: 'rejected',
        changedByStaffId: actor.id,
        reason: cancelled ? 'refund_cancelled_by_ceo' : isCeo ? 'refund_rejected_by_ceo' : 'refund_rejected_by_finance',
        changedAt: now,
      });
      const restored = cancelled ? await restoreAfterCancelledRefund(tx, payment, rootId, actor.id, now) : [];
      let rejectionId: string | null = null;
      let seekerCode: string | null = null;
      if (ruleBased) {
        if (payment.jobSeekerId) {
          const seeker = await tx.jobSeeker.findUnique({ where: { id: payment.jobSeekerId }, select: { code: true, paymentReceivedAt: true } });
          seekerCode = seeker?.code ?? null;
          rejectionId = (await recordRefundRejection(tx, { kind: 'job_seeker', jobSeekerId: payment.jobSeekerId, guaranteeStartedAt: seeker?.paymentReceivedAt ?? null, placementId: null, paymentId: payment.id, amountPaise: payment.amount, reason, actorId: actor.id, actorRole: actor.role, at: now }))?.id ?? null;
        } else if (rootId) {
          rejectionId = (await recordRefundRejection(tx, { kind: 'business', jobSeekerId: null, guaranteeStartedAt: null, placementId: rootId, paymentId: payment.id, amountPaise: payment.amount, reason, actorId: actor.id, actorRole: actor.role, at: now }))?.id ?? null;
        }
      }
      return { fromStatus: current.status, cancelled, restored, rejectionId, seekerCode };
    });
    await this.audit.log({
      actorId: actor.id,
      action: result.cancelled ? 'refund_cancelled' : 'refund_rejected',
      entityType: payment.jobSeekerId ? 'job_seeker' : 'placement',
      entityCode: result.seekerCode ?? placement?.code ?? payment.code,
      before: { status: result.fromStatus },
      after: { status: 'rejected', amountPaise: payment.amount, payment: payment.code, rejectionId: result.rejectionId, ruleBased, restored: result.restored, by: actor.role },
      reason,
    });
    return { ref, status: 'rejected', amountPaise: payment.amount, rejectedAt: now.toISOString(), ...(result.cancelled ? { cancelled: true, restored: result.restored } : {}) };
  }

  async list(actorId: string, filters: { who?: string; approval?: string; search?: string }, now = new Date()) {
    const policy = await this.pricing.current();
    const limit = policy.financeBusinessRefundLimitPaise;
    const [due, open, paid] = await Promise.all([
      this.refunds.getRefundsDue(actorId, now),
      this.prisma.payment.findMany({
        where: { type: { in: ['refund', 'duplicate_refund'] }, status: { in: OPEN_REFUND_STATUSES } },
        include: { jobSeeker: { select: { id: true, code: true, name: true } }, placement: { select: { id: true, code: true, business: { select: { id: true, code: true, name: true } } } }, business: { select: { id: true, code: true, name: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.payment.findMany({ where: { type: { in: ['refund', 'duplicate_refund'] }, status: { in: RECEIVED_STATUSES }, paidAt: { gte: istStartOfMonth(now), lte: now } }, select: { amount: true } }),
    ]);
    const rows: RefundRow[] = [];
    for (const d of due) {
      if (d.type === 'job_seeker') {
        rows.push({
          ref: `js-${d.id}`,
          kind: 'job_seeker',
          subject: { id: d.id, code: d.code, name: d.name ?? d.jobSeeker?.name ?? null },
          placement: null,
          amountPaise: d.amount,
          why: `${policy.jobSeekerGuaranteeDays}-day guarantee ran out`,
          check: { eligible: true, text: 'Eligible · checked by the system' },
          approval: 'within_limit',
          approvalText: 'Within your limit',
          state: 'due',
          paymentId: null,
          paymentCode: null,
          jobSeekerId: d.id,
          placementId: null,
          daysOwed: d.daysOwed,
          since: d.dueSince,
        });
      } else {
        const needs = businessRefundNeedsCeo({ actorRole: 'finance', amountPaise: d.amount, limitPaise: limit });
        rows.push({
          ref: `pl-${d.id}`,
          kind: 'business',
          subject: { id: null, code: d.code, name: d.businessName ?? d.placement?.businessName ?? null },
          placement: { id: d.id, code: d.code },
          amountPaise: d.amount,
          why: `no replacement in ${policy.replacementSearchDays} days`,
          check: { eligible: true, text: 'Eligible · checked by the system' },
          approval: needs ? 'needs_ceo' : 'within_limit',
          approvalText: needs ? CEO_REASON_TEXT.above_finance_limit : 'Within your limit',
          state: 'due',
          paymentId: null,
          paymentCode: null,
          jobSeekerId: null,
          placementId: d.id,
          daysOwed: d.daysOwed,
          since: d.dueSince,
        });
      }
    }
    // NB-03 (5 Dec 2026): a raised refund can be paid only to saved payout details (as on Payouts).
    const ownerOf = (p: (typeof open)[number]) =>
      p.jobSeekerId || p.subjectType === 'job_seeker'
        ? { ownerType: 'job_seeker' as const, ownerId: p.jobSeekerId || p.subjectId }
        : { ownerType: 'business' as const, ownerId: p.businessId || p.placement?.business?.id || p.subjectId };
    const owners = open.filter((p) => !p.refundPayerLinkId).map(ownerOf);
    const accounts = owners.length
      ? await this.prisma.payoutAccount.findMany({ where: { OR: owners.map((o) => ({ ownerType: o.ownerType, ownerId: o.ownerId })), status: { not: 'superseded' } }, orderBy: { createdAt: 'desc' } })
      : [];
    for (const p of open) {
      const business = !p.jobSeekerId && Boolean(p.placementId || p.businessId);
      // Codex on #283: a refund before a passed ID check goes back to whoever paid (AGENTS.md §6). When
      // another person paid by a payment-only link, the job seeker's payout details are the wrong
      // recipient: no details link is offered and it is not payable from here.
      const otherPayer = Boolean(p.refundPayerLinkId);
      const owner = otherPayer ? null : ownerOf(p);
      const account = owner ? ((p.payoutAccountId ? accounts.find((a) => a.id === p.payoutAccountId) : undefined) ?? accounts.find((a) => a.ownerType === owner.ownerType && a.ownerId === owner.ownerId) ?? null) : null;
      const payable = payoutState({ status: 'approved', withCeo: false, account: account ? { status: account.status, activeFrom: account.activeFrom } : null, now });
      const details: RefundRow['details'] = otherPayer ? 'other_payer' : payable.state === 'no_details' ? 'none' : payable.state === 'waiting_48h' ? 'waiting_48h' : payable.state === 'flagged' ? 'flagged' : 'ok';
      // Same rule as Payouts: a pending business refund over Finance's limit is
      // the CEO's even before anyone sent it (businessRefundNeedsCeo).
      const ceoReason =
        p.ceoApprovalReason === 'cancel_requested'
          ? 'cancel_requested'
          : p.status === 'pending'
          ? (p.ceoApprovalReason ??
            (business ? businessRefundNeedsCeo({ actorRole: 'finance', amountPaise: p.amount, limitPaise: limit, outsideRules: p.outsideRules }) : p.outsideRules ? 'goodwill' : null))
          : null;
      const withCeo = Boolean(ceoReason);
      const biz = p.business ?? p.placement?.business ?? null;
      const state: RefundRow['state'] = withCeo ? 'with_ceo' : p.status === 'failed' ? 'failed' : p.status === 'processing' ? 'processing' : 'to_pay';
      rows.push({
        ref: `pay-${p.id}`,
        kind: business ? 'business' : 'job_seeker',
        subject: business ? { id: biz?.id ?? null, code: biz?.code ?? null, name: biz?.name ?? null } : { id: p.jobSeeker?.id ?? null, code: p.jobSeeker?.code ?? null, name: p.jobSeeker?.name ?? null },
        placement: p.placement ? { id: p.placement.id, code: p.placement.code } : null,
        amountPaise: p.amount,
        why: refundWhy(p, business, policy),
        check: p.outsideRules ? { eligible: false, text: 'Outside the rules' } : { eligible: true, text: p.status === 'approved' ? 'Approved · ready to pay' : 'Eligible · checked by the system' },
        approval: withCeo ? 'with_ceo' : 'within_limit',
        approvalText: withCeo ? (CEO_REASON_TEXT[ceoReason ?? 'goodwill'] ?? 'Needs the CEO') : p.status === 'approved' && p.approvedByStaffId ? 'Approved' : 'Within your limit',
        state,
        paymentId: p.id,
        paymentCode: p.code,
        jobSeekerId: p.jobSeekerId,
        placementId: p.placementId,
        daysOwed: null,
        since: (p.sentToCeoAt ?? p.approvedAt ?? p.createdAt).toISOString(),
        owner,
        details,
        paymentStatus: p.status,
        payableAt: owner ? (payable.payableAt?.toISOString() ?? null) : null,
        approvedDaysAgo: p.approvedAt ? Math.max(0, Math.floor((now.getTime() - p.approvedAt.getTime()) / 86_400_000)) : null,
      });
    }
    const q = filters.search?.toLowerCase();
    const filtered = rows.filter((r) => {
      if (filters.who === 'job_seeker' && r.kind !== 'job_seeker') return false;
      if (filters.who === 'business' && r.kind !== 'business') return false;
      if (filters.approval === 'within_limit' && r.approval !== 'within_limit') return false;
      if (filters.approval === 'needs_ceo' && r.approval === 'within_limit') return false;
      if (q && ![r.subject.code, r.subject.name, r.placement?.code, r.paymentCode].some((v) => v?.toLowerCase().includes(q))) return false;
      return true;
    });
    // Payable now: within the limit, not failed, and (once raised) with payout details ready (NB-03).
    const within = rows.filter((r) => r.approval === 'within_limit' && r.state !== 'failed' && (!r.details || r.details === 'ok'));
    const waitingDetails = rows.filter((r) => r.approval === 'within_limit' && r.state !== 'failed' && r.details && r.details !== 'ok');
    const withCeo = rows.filter((r) => r.approval !== 'within_limit');
    return {
      rows: filtered,
      summary: {
        withinLimitCount: within.length,
        waitingDetailsCount: waitingDetails.length,
        waitingDetailsPaise: sumPaise(waitingDetails.map((r) => r.amountPaise)),
        toPayPaise: sumPaise(within.map((r) => r.amountPaise)),
        withCeoCount: withCeo.length,
        withCeoPaise: sumPaise(withCeo.map((r) => r.amountPaise)),
        paidThisMonthPaise: sumPaise(paid.map((p) => p.amount)),
        paidThisMonthCount: paid.length,
        businessRefundLimitPaise: limit,
      },
    };
  }

  /**
   * P2-05 (5 Dec 2026): Finance cannot cancel a refund that is already approved (only the CEO can;
   * a refund before a passed ID check is approved the moment it is raised). "Ask the CEO to cancel"
   * records the request on the refund (ceoApprovalReason = cancel_requested, who, when, the reason as
   * its note) WITHOUT changing its status (Codex on #285): it leaves Finance's pay list and shows on
   * the CEO's Refund approvals. The CEO cancels it there (the usual reject of an approved refund, which
   * puts the job seeker or placement back) or keeps it (keepRefund: the request is cleared and the
   * refund carries on unchanged). Audited.
   */
  async askCeoToCancel(actorId: string, ref: string, input: { reason?: unknown }, now = new Date()) {
    const actor = await this.prisma.staff.findUnique({ where: { id: actorId }, select: { id: true, role: true } });
    if (!actor || !['finance', 'ceo'].includes(actor.role)) throw new ForbiddenException('Only Finance asks the CEO to cancel a refund');
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    if (!reason) throw new BadRequestException('Write why the refund should be cancelled');
    if (reason.length > 500) throw new BadRequestException('Keep the reason under 500 characters');
    const payment = await this.raisedRefund(ref);
    if (!['approved', 'failed'].includes(payment.status)) throw new ConflictException(`Refund ${payment.code} is ${payment.status}: only an approved refund is sent to the CEO to cancel`);
    if (payment.bankUtr) throw new ConflictException(`Refund ${payment.code} already has a UTR recorded; check the bank first`);
    if (payment.ceoApprovalReason) throw new ConflictException(`Refund ${payment.code} is already with the CEO`);
    const note = `Finance asks the CEO to cancel: ${reason}`;
    const marked = await this.prisma.payment.updateMany({
      where: { id: payment.id, status: payment.status, bankUtr: null, ceoApprovalReason: null },
      data: { ceoApprovalReason: 'cancel_requested', sentToCeoByStaffId: actor.id, sentToCeoAt: now, approvalNote: payment.approvalNote ? `${note} · earlier note: ${payment.approvalNote}`.slice(0, 1000) : note },
    });
    if (marked.count !== 1) throw new ConflictException(`Refund ${payment.code} changed meanwhile; reload`);
    await this.audit.log({
      actorId: actor.id,
      action: 'refund.cancel_requested',
      entityType: 'payment',
      entityCode: payment.code,
      before: { status: payment.status, ceoApprovalReason: null },
      after: { status: payment.status, ceoApprovalReason: 'cancel_requested', amountPaise: payment.amount },
      changedFields: ['ceoApprovalReason', 'sentToCeoByStaffId', 'sentToCeoAt', 'approvalNote'],
      reason,
    });
    return { ref, status: payment.status, withCeo: true };
  }

  /** The CEO declines Finance's cancel request: the request is cleared and the refund carries on unchanged. */
  async keepRefund(actorId: string, ref: string, input: { note?: unknown }, now = new Date()) {
    const actor = await this.prisma.staff.findUnique({ where: { id: actorId }, select: { id: true, role: true } });
    if (!actor || actor.role !== 'ceo') throw new ForbiddenException('Only the CEO decides a cancel request');
    const payment = await this.raisedRefund(ref);
    if (payment.ceoApprovalReason !== 'cancel_requested') throw new ConflictException(`Refund ${payment.code} has no cancel request`);
    const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 300) : null;
    const cleared = await this.prisma.payment.updateMany({
      where: { id: payment.id, ceoApprovalReason: 'cancel_requested' },
      data: { ceoApprovalReason: null, approvalNote: `${payment.approvalNote ?? ''} · the CEO kept the refund${note ? `: ${note}` : ''}`.slice(0, 1000) },
    });
    if (cleared.count !== 1) throw new ConflictException(`Refund ${payment.code} changed meanwhile; reload`);
    await this.audit.log({
      actorId: actor.id,
      action: 'refund.cancel_request_declined',
      entityType: 'payment',
      entityCode: payment.code,
      before: { status: payment.status, ceoApprovalReason: 'cancel_requested' },
      after: { status: payment.status, ceoApprovalReason: null, at: now.toISOString() },
      changedFields: ['ceoApprovalReason', 'approvalNote'],
      reason: note ?? 'The CEO kept the refund',
    });
    return { ref, status: payment.status, withCeo: false };
  }

  /** A raised refund by its pay-<id> reference (a refund or a paid-twice refund). */
  private async raisedRefund(ref: string) {
    const match = /^pay-([0-9a-f-]{36})$/i.exec(ref);
    if (!match) throw new NotFoundException(`Refund '${ref.slice(0, 60)}' not found`);
    const payment = await this.prisma.payment.findUnique({ where: { id: match[1] } });
    // Codex on #285: a paid-twice refund (duplicate_refund) can be asked about too.
    if (!payment || !['refund', 'duplicate_refund'].includes(payment.type)) throw new NotFoundException('Refund not found');
    return payment;
  }

  /** One refund with every check the system did, ready to pay. `ref` is js-<id>, pl-<id> or pay-<id>. */
  async detail(actorId: string, refValue: string, now = new Date()) {
    // NB-01 (5 Dec 2026): older bells linked to the bare payment id; it is the same as pay-<id>.
    const ref = /^[0-9a-f-]{36}$/i.test(refValue) ? `pay-${refValue.toLowerCase()}` : refValue;
    const match = /^(js|pl|pay)-([0-9a-f-]{36})$/i.exec(ref);
    if (!match) throw new NotFoundException(`Refund '${refValue.slice(0, 60)}' not found. Open it from Refunds.`);
    const [, kind, id] = match;
    const policy = await this.pricing.current();
    const limit = policy.financeBusinessRefundLimitPaise;
    const list = await this.list(actorId, {}, now);
    // A refund already paid or decided is not in the queue: it still shows, read-only (row = null).
    const row = list.rows.find((r) => r.ref === ref) ?? null;
    const payment = kind === 'pay' ? await this.prisma.payment.findUnique({ where: { id } }) : null;
    if (kind === 'pay' && (!payment || !['refund', 'duplicate_refund'].includes(payment.type))) throw new NotFoundException('Refund not found');
    const placementId = kind === 'pl' ? id : (payment?.placementId ?? null);
    const jobSeekerId = kind === 'js' ? id : (payment?.jobSeekerId ?? null);
    const decided = payment ? { status: payment.status, paidAt: payment.paidAt?.toISOString() ?? null, utr: payment.bankUtr, approvedAt: payment.approvedAt?.toISOString() ?? null } : null;

    // 1 Dec 2026: the ₹499 first hire refunded because no one was selected in time (a business-level refund).
    const byHand = payment?.refundKind === POSITION_FEE_REFUND_KIND;
    if (payment && (byHand || payment.refundKind === FIRST_HIRE_UNFILLED_REFUND_KIND) && payment.businessId && !placementId) {
      const refunded = byHand && payment.refundsPaymentId ? await this.prisma.payment.findUnique({ where: { id: payment.refundsPaymentId }, select: { code: true, confirmedAt: true } }) : null;
      const [business, account, placements] = await Promise.all([
        this.prisma.business.findUnique({ where: { id: payment.businessId }, select: { id: true, code: true, name: true, firstHirePaidAt: true } }),
        this.prisma.payoutAccount.findFirst({ where: { ownerType: 'business', ownerId: payment.businessId, status: { not: 'superseded' } }, orderBy: { createdAt: 'desc' }, select: { method: true, maskedValue: true, verifiedName: true, status: true } }),
        this.prisma.placement.count({ where: { businessId: payment.businessId, status: { not: 'cancelled' } } }),
      ]);
      if (!business) throw new NotFoundException('Business not found');
      const amount = row?.amountPaise ?? payment.amount;
      const withinLimit = amount <= limit;
      return {
        ref,
        kind: 'business' as const,
        row,
        decided,
        business: { id: business.id, code: business.code, name: business.name },
        fee: { feePaise: amount, gstPaise: 0, totalPaise: amount },
        why: byHand ? (payment.approvalNote ?? `Interview fee ${this.rupees(amount)} from the app`) : `First hire ${this.rupees(amount)}: no one selected within ${policy.firstHireRefundDays} days of the payment`,
        amountPaise: amount,
        percent: 100,
        checks: byHand ? [
          { ok: Boolean(refunded?.confirmedAt), text: refunded?.confirmedAt ? `${refunded.code} paid on ${refunded.confirmedAt.toISOString().slice(0, 10)}` : 'The payment was not found' },
          { ok: withinLimit, text: withinLimit ? `${this.rupees(amount)} is within your ${this.rupees(limit)} limit` : `${this.rupees(amount)} is over your ${this.rupees(limit)} limit · the CEO approves` },
        ] : [
          { ok: Boolean(business.firstHirePaidAt), text: business.firstHirePaidAt ? `Paid on ${business.firstHirePaidAt.toISOString().slice(0, 10)}` : 'No first-hire payment found' },
          { ok: placements === 0, text: placements === 0 ? 'No one selected since' : `${placements} person${placements === 1 ? '' : 's'} selected since: not owed` },
          { ok: withinLimit, text: withinLimit ? `${this.rupees(amount)} is within your ${this.rupees(limit)} limit` : `${this.rupees(amount)} is over your ${this.rupees(limit)} limit · the CEO approves` },
        ],
        payTo: account ? { method: account.method, masked: account.maskedValue, verifiedName: account.verifiedName, status: account.status } : null,
        withinLimit,
        limitPaise: limit,
      };
    }

    if (placementId && !jobSeekerId) {
      const placement = await this.prisma.placement.findUnique({
        where: { id: placementId },
        select: {
          id: true, code: true, placementFee: true, gstAmount: true, paidAt: true, joinedDate: true, dropoutReportedAt: true, rootPlacementId: true, status: true,
          business: { select: { id: true, code: true, name: true, suspendedAt: true, suspendedUntil: true } },
          jobSeeker: { select: { name: true } },
          vacancy: { select: { tradeSkill: true } },
        },
      });
      if (!placement) throw new NotFoundException('Placement not found');
      const rootId = placement.rootPlacementId ?? placement.id;
      const [claim, candidates, bypass, account] = await Promise.all([
        this.prisma.replacementClaim.findFirst({ where: { placement: { OR: [{ id: rootId }, { rootPlacementId: rootId }] }, decision: 'accepted' }, orderBy: { decidedAt: 'desc' }, include: { decidedByStaff: { select: { name: true, role: true } } } }),
        this.prisma.replacementCandidate.findMany({ where: { placement: { OR: [{ id: rootId }, { rootPlacementId: rootId }] } }, select: { status: true, rejectionReason: true } }),
        this.prisma.reviewFlag.count({ where: { kind: 'bypass_suspected', status: 'open', subjectType: 'business', subjectId: placement.business.id } }),
        this.prisma.payoutAccount.findFirst({ where: { ownerType: 'business', ownerId: placement.business.id, status: { not: 'superseded' } }, orderBy: { createdAt: 'desc' }, select: { method: true, maskedValue: true, verifiedName: true, status: true } }),
      ]);
      // The refund's basis (review M1): the parts saved at approval, otherwise the chain's first fee plus
      // paid salary differences — never one row's own fee.
      const chain = payment?.refundParts ? null : await chainRefundOf(this.prisma, rootId);
      const basis = payment?.refundParts ? refundBasis(payment.refundParts, placement) : chain && chain.feePaise > 0 ? { feePaise: chain.feePaise, gstPaise: chain.gstPaise } : { feePaise: placement.placementFee, gstPaise: placement.gstAmount };
      const amount = row?.amountPaise ?? payment?.amount ?? basis.feePaise;
      // M10 (rev 178): the search does not end while the business is suspended; it continues after.
      const searchEnds = (claim?.reportedAt ?? placement.dropoutReportedAt) && !claimClockPaused(claim, placement.business, now)
        ? new Date((claim?.reportedAt ?? placement.dropoutReportedAt)!.getTime() + policy.replacementSearchDays * 86_400_000 + claimPausedMs(claim, placement.business, now))
        : null;
      const shown = candidates.length;
      const refused = candidates.filter((c) => c.status === 'rejected').length;
      const withinLimit = amount <= limit;
      const checks = [
        { ok: claim?.reportedWithinDeadline ?? false, text: `Reported within ${policy.claimReportDays} days of the worker leaving` },
        { ok: claim?.feePaidInFull ?? Boolean(placement.paidAt), text: 'Fee paid in full' },
        { ok: Boolean(searchEnds && searchEnds <= now) && !candidates.some((c) => c.status === 'accepted'), text: `${policy.replacementSearchDays}-day search ended · ${shown} candidate${shown === 1 ? '' : 's'} shown${refused ? `, ${refused} refused by the owner` : ''}` },
        { ok: bypass === 0, text: bypass ? 'A bypass flag is open on this business' : 'No bypass flag on this business' },
        { ok: withinLimit, text: withinLimit ? `${this.rupees(amount)} is within your ${this.rupees(limit)} limit` : `${this.rupees(amount)} is over your ${this.rupees(limit)} limit · the CEO approves` },
      ];
      return {
        ref,
        kind: 'business' as const,
        row,
        decided,
        business: placement.business,
        placement: { id: placement.id, code: placement.code, role: placement.vacancy?.tradeSkill ?? null, workerName: placement.jobSeeker?.name ?? null, joinedDate: placement.joinedDate?.toISOString() ?? null, dropoutReportedAt: placement.dropoutReportedAt?.toISOString() ?? null, status: placement.status },
        fee: { feePaise: basis.feePaise, gstPaise: basis.gstPaise, totalPaise: basis.feePaise + basis.gstPaise },
        why: claim ? `Claim accepted by ${claim.decidedByStaff?.name ?? 'the Team Lead'} · ${policy.replacementSearchDays}-day replacement search ended with no one accepted` : `${policy.replacementSearchDays}-day replacement search ended with no one accepted`,
        amountPaise: amount,
        percent: basis.feePaise > 0 ? Math.round((amount * 100) / basis.feePaise) : null,
        checks,
        payTo: account ? { method: account.method, masked: account.maskedValue, verifiedName: account.verifiedName, status: account.status } : null,
        withinLimit,
        limitPaise: limit,
      };
    }

    if (!jobSeekerId) throw new NotFoundException('Refund not found');
    const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: jobSeekerId }, select: { id: true, code: true, name: true, status: true, paymentReceivedAt: true, guaranteeStartsAt: true } });
    if (!seeker) throw new NotFoundException('Job seeker not found');
    const [hits, account] = await Promise.all([
      this.prisma.jobSeekerHit.findMany({ where: { jobSeekerId, reversedAt: null, supersededAt: null }, select: { reason: true } }),
      this.prisma.payoutAccount.findFirst({ where: { ownerType: 'job_seeker', ownerId: jobSeekerId, status: { not: 'superseded' } }, orderBy: { createdAt: 'desc' }, select: { method: true, maskedValue: true, verifiedName: true, status: true } }),
    ]);
    const forfeiting = hits.filter((h) => ['offer_declined', 'offer_no_reply', 'interview_no_show', 'offer_rejected'].includes(h.reason)).length;
    // Rev 211: the 30 days run from guaranteeStartsAt (paid and ID passed), not from the payment.
    const ends = seeker.guaranteeStartsAt ? new Date(seeker.guaranteeStartsAt.getTime() + policy.jobSeekerGuaranteeDays * 86_400_000) : null;
    const amount = row?.amountPaise ?? payment?.amount ?? policy.activationFeePaise;
    // Rev 211: a refund before a passed ID check, recorded because he asked; it goes back to whoever paid.
    const idNotVerified = payment?.refundKind === ID_NOT_VERIFIED_REFUND_KIND;
    const payerLink = payment?.refundPayerLinkId
      ? await this.prisma.publicLink.findUnique({ where: { id: payment.refundPayerLinkId }, select: { phone: true, metadata: true } })
      : null;
    const refundTo = payerLink
      ? { kind: 'other_payer' as const, maskedPhone: maskedPayerPhone(payerLink.phone), relation: typeof (payerLink.metadata as { relation?: unknown } | null)?.relation === 'string' ? String((payerLink.metadata as { relation: string }).relation) : null }
      : { kind: 'job_seeker' as const };
    if (idNotVerified) {
      return {
        ref,
        kind: 'job_seeker' as const,
        row,
        decided,
        jobSeeker: { id: seeker.id, code: seeker.code, name: seeker.name, status: seeker.status },
        why: ID_NOT_VERIFIED_REFUND_LABEL,
        refundKind: ID_NOT_VERIFIED_REFUND_KIND,
        refundTo,
        amountPaise: amount,
        checks: [
          { ok: Boolean(seeker.paymentReceivedAt), text: seeker.paymentReceivedAt ? `Paid ${this.rupees(amount)} on ${seeker.paymentReceivedAt.toISOString().slice(0, 10)}` : 'No registration payment found' },
          { ok: !seeker.guaranteeStartsAt, text: seeker.guaranteeStartsAt ? 'His ID check passed: the day-30 rules apply' : 'No ID check passed (his 30 days never started)' },
          { ok: true, text: 'Asked for by the job seeker; never automatic' },
          { ok: true, text: refundTo.kind === 'other_payer' ? `Goes back to the person who paid (${refundTo.maskedPhone ?? 'number not kept'}${refundTo.relation ? `, ${refundTo.relation}` : ''})` : 'Goes back to the job seeker (he paid himself)' },
        ],
        payTo: refundTo.kind === 'other_payer' ? null : account ? { method: account.method, masked: account.maskedValue, verifiedName: account.verifiedName, status: account.status } : null,
        withinLimit: true,
        limitPaise: limit,
      };
    }
    return {
      ref,
      kind: 'job_seeker' as const,
      row,
      decided,
      jobSeeker: { id: seeker.id, code: seeker.code, name: seeker.name, status: seeker.status },
      why: payment?.type === 'duplicate_refund' ? 'Paid ₹499 twice' : `${policy.jobSeekerGuaranteeDays}-day guarantee ran out without a suitable offer`,
      amountPaise: amount,
      // P2-11 (5 Dec 2026): a paid-twice refund has its own checks (the day-30 ones do not apply).
      checks: payment?.type === 'duplicate_refund'
        ? [
            { ok: Boolean(seeker.paymentReceivedAt), text: seeker.paymentReceivedAt ? `First ₹499 already paid on ${istDay(seeker.paymentReceivedAt)}` : 'No first payment found' },
            { ok: true, text: `A second ${this.rupees(payment.amount)} came in for the same request: the extra goes back` },
            { ok: true, text: 'Raised by the system when the second payment arrived; Finance pays it back' },
          ]
        : [
        { ok: Boolean(seeker.paymentReceivedAt), text: seeker.paymentReceivedAt ? `Paid ${this.rupees(amount)} on ${seeker.paymentReceivedAt.toISOString().slice(0, 10)}` : 'No registration payment found' },
        { ok: Boolean(ends && ends <= now), text: ends ? `${policy.jobSeekerGuaranteeDays} days ended on ${ends.toISOString().slice(0, 10)}` : 'Guarantee not started (ID check not passed)' },
        { ok: forfeiting === 0, text: forfeiting ? `${forfeiting} suitable offer${forfeiting === 1 ? '' : 's'} turned down or missed` : 'No suitable offer turned down' },
        { ok: hits.length < policy.maxHits && seeker.status !== 'deactivated', text: `Not deactivated (${hits.length} of ${policy.maxHits} hits)` },
        { ok: seeker.status !== 'placed', text: seeker.status === 'placed' ? 'Placed in a job' : 'Not placed' },
      ],
      payTo: account ? { method: account.method, masked: account.maskedValue, verifiedName: account.verifiedName, status: account.status } : null,
      withinLimit: true,
      limitPaise: limit,
    };
  }

  private rupees(paise: number): string {
    return `₹${Math.floor(paise / 100).toLocaleString('en-IN')}`;
  }
}

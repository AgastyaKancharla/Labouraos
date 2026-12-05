import { OwnTeam, businessesOwnedBy } from '../../common/rbac/own-team';
import { SYSTEM_ACTOR_ID } from '../../common/audit/system-actor';
import { istMonth } from '../finance/finance-rules';
import { managerRecordWheres } from '../../common/rbac/manager-scope';
import { ensurePayPageToken } from '../payment/pay-page-token';
import { maskPhoneLast4 } from '../../common/rbac/pii-masking.interceptor';
import { queryText } from '../../common/http/plain-query';
import { isBusinessSuspended } from '../business/business-candidate-access';
import { chainRefundOf } from './chain-refund';
import { claimPausedMs, claimRefundPause, resumeEndedSuspensions } from './claim-clock';
import { announceUpgradeCancelled, cancelUpgradeInTx, UPGRADE_TO_CANCEL_SELECT } from './cancel-upgrade';
import { invoiceGstSplit } from './invoice-gst-split';
import { assertRejectionOverride, findRefundRejection, refundLockKey } from '../refund/refund-rejection';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';
import { AuditService } from '../../common/audit/audit.service';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import {
  calculatePlacementFee,
  calculateGst,
  formatINR,
  toRupees,
} from '../../common/money/money';
import { JobSeekerService } from '../job-seeker/job-seeker.service';
import { PaymentService } from '../payment/payment.service';
import { UpiCollectionService } from '../payment/upi-collection.service';
import { PaymentSucceededHooks } from '../payment/payment-succeeded-hooks';
import { syncVacancyFill, vacanciesToSync } from './vacancy-fill';
import { PricingService } from '../pricing/pricing.service';
import { RecordJoinedDto } from './dto/record-joined.dto';
import { ReportClaimDto } from './dto/report-claim.dto';
import { DecideClaimDto } from './dto/decide-claim.dto';
import { isValidClaimReason, isRejectClaimReason } from './claim-reasons';
import { addDays, daysBetween, istDayOf, istDayStart } from './claim-dates';
import { isAutoRejectionCode, isReviewRejectionCode, refileRule, rejectionCodeOf } from './claim-refile';
import { isUniqueViolation } from '../../common/money/utr-registry';
import { ApprovePlacementRefundDto } from './dto/approve-refund.dto';
import { evaluatePlacementRefundEligibility } from './placement-refund-eligibility';
import { businessRefundNeedsCeo, ceoApprovalMessage } from '../../common/money/approval-limits';
import { decisionTime } from '../../common/time/decision-time';
import { stripMoney } from '../../common/rbac/money-visibility';

/**
 * Who sees company money (placement fee, GST) on placements: the CEO and Finance.
 * Managers never see money; agents and Team Leads see none either (a field agent
 * selling in the shop works the fee out with the fee calculator, Master Guide).
 */
const PLACEMENT_MONEY_ROLES: ReadonlySet<string> = new Set(['ceo', 'finance']);
import {
  LIVE_PAYOUT_STATUSES,
  alreadyExists,
  isDuplicatePayout,
  lockSubject,
} from '../../common/money/one-per-subject';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import {
  GstInvoiceResponse,
  InvoiceCustomer,
  InvoicePlacementInfo,
  InvoiceSupplier,
} from './dto/gst-invoice.dto';
import { ExportPlacementsQueryDto, RegulatoryPlacementExportRow } from './dto/export-placements.dto';
import { EditPolicyService, EditActor, pickEditableFields } from '../../common/edit-policy/edit-policy.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { MessagingService } from '../message/messaging.service';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { CustomerNotificationService } from '../customer-notification/customer-notification.service';
import { placementInvoiceAmounts } from './placement-invoice';
import { FIRST_HIRE_NO_GUARANTEE_MESSAGE, FIRST_HIRE_OUTSIDE_CONFIRMED_BY, FirstHirePlan, firstHireFee, firstHirePaidOutsideAmount, firstHireRefundDue, firstHireRequestAmount, gstInside, isFirstHirePlan, paidOutsideGstPercent, splitFirstHireCredit } from '../first-hire/first-hire.rules';

export function calculateDaysElapsed(
  startDate: Date,
  asOfOrIsPaused?: boolean | Date,
  pausedAt?: Date | null,
  asOf: Date = new Date(),
): number {
  let effectiveEnd: Date;
  if (typeof asOfOrIsPaused === 'boolean') {
    effectiveEnd = asOfOrIsPaused && pausedAt ? pausedAt : asOf;
  } else if (asOfOrIsPaused instanceof Date) {
    effectiveEnd = asOfOrIsPaused;
  } else {
    effectiveEnd = asOf;
  }
  const diffMs = Math.max(0, effectiveEnd.getTime() - startDate.getTime());
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * The only column PATCH /placements/:id writes (security AC-1). Every other
 * placement change has a dedicated route: payment and fee (UPI / Finance),
 * joining date (joining call), joined (POST /placements/:id/joined), claims,
 * refunds, cancelling an upgrade. The agreed salary: CEO only (M1); before
 * payment the fee, GST and pending request are worked out again with it.
 */
export const ALLOWED_PLACEMENT_UPDATE_FIELDS: ReadonlySet<string> = new Set(['agreedSalary']);

@Injectable()
export class PlacementService {
  private readonly logger = new Logger(PlacementService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly idService: IdService,
    private readonly auditService: AuditService,
    private readonly jobSeekerService: JobSeekerService,
    private readonly paymentService: PaymentService,
    private readonly pricingService: PricingService,
    private readonly upiCollectionService: UpiCollectionService,
    private readonly reviewFlags: ReviewFlagService,
    private readonly editPolicyService: EditPolicyService,
    @Optional() private readonly messaging?: MessagingService,
    @Optional() private readonly customerNotifications?: CustomerNotificationService,
    @Optional() private readonly reportingScope?: ReportingScopeService,
    @Optional() succeededHooks?: PaymentSucceededHooks,
  ) {
    // C2-05: a paid fee may fill the vacancy's last opening — it closes as filled at once.
    succeededHooks?.on('placement_fee', (paymentId) => this.syncVacancyAfterPayment(paymentId));
    succeededHooks?.on('replacement_upgrade', (paymentId) => this.syncVacancyAfterPayment(paymentId));
  }

  /** C2-05: after a placement fee reached the bank, the vacancy closes as filled when every opening is filled. */
  async syncVacancyAfterPayment(paymentId: string): Promise<void> {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId }, select: { placement: { select: { vacancyId: true } } } });
    if (payment?.placement?.vacancyId) await this.syncVacancies([payment.placement.vacancyId]);
  }

  /**
   * C2-05 (CEO check 5 Dec 2026): every fresh vacancy whose filled count reached its headcount closes
   * as filled; one this rule closed opens again when a hire was refunded or the worker left with no
   * replacement search (vacancy-fill.ts). Audited as the System. After a fee is paid, daily
   * (joining-reward job) and at start, so VC-00018-like rows already full are put right.
   */
  async syncVacancies(ids?: string[], now = new Date()): Promise<{ filled: number; reopened: number }> {
    const list = ids ?? (await vacanciesToSync(this.prisma));
    let filled = 0;
    let reopened = 0;
    for (const id of list) {
      const result = await this.prisma.$transaction((tx) => syncVacancyFill(tx, id, now));
      if (!result) continue;
      if (result === 'filled') filled += 1;
      else reopened += 1;
      const v = await this.prisma.vacancy.findUnique({ where: { id }, select: { code: true, city: true, headcount: true } });
      await this.auditService.log({
        action: result === 'filled' ? 'vacancy.filled' : 'vacancy.reopened', entityType: 'Vacancy', entityCode: v?.code ?? id, actorId: SYSTEM_ACTOR_ID, city: v?.city ?? undefined,
        before: { status: result === 'filled' ? 'open' : 'filled' },
        after: { status: result === 'filled' ? 'filled' : 'open', headcount: v?.headcount ?? null },
        changedFields: ['status'],
        reason: result === 'filled' ? 'Every opening is filled (fee paid)' : 'A hire was refunded or the worker left: an opening is free again',
      });
    }
    return { filled, reopened };
  }

  async update(id: string, dto: Record<string, unknown>, actor: EditActor | string) {
    let editActor: EditActor;
    if (typeof actor === 'string') {
      const staff = await this.prisma.staff.findUnique({
        where: { id: actor },
        select: { id: true, role: true, teamLeadId: true },
      });
      if (staff) {
        editActor = { id: staff.id, role: staff.role, teamLeadId: staff.teamLeadId };
      } else {
        editActor = { id: actor, role: 'manager' };
      }
    } else {
      editActor = actor;
    }

    const reason = typeof dto.reason === 'string' ? dto.reason : undefined;
    // Security (AC-1): only the agreed salary. Status, payment (paidAt, fee, GST,
    // invoice), joining and joined dates, the guarantee and replacement chain
    // have their own routes, and relations are never written here.
    const updates = pickEditableFields(dto, ALLOWED_PLACEMENT_UPDATE_FIELDS, 'placement');
    if ('agreedSalary' in updates && (!Number.isInteger(updates.agreedSalary) || (updates.agreedSalary as number) <= 0)) {
      throw new BadRequestException('agreedSalary must be a whole number of paise');
    }

    const { record, diff } = await this.editPolicyService.assertCanEdit({
      actor: editActor,
      entityType: 'placement',
      entityId: id,
      updates,
      reason,
    });

    if (!diff || !diff.hasChange) {
      return record;
    }

    // M1: the agreed salary sets the fee (and, once paid, the base a later replacement's
    // salary-difference fee is measured against, D3), so only the CEO changes it.
    if (diff.changedFields.includes('agreedSalary') && editActor.role !== 'ceo') {
      throw new ForbiddenException("Only the CEO can change a placement's agreed salary: it sets the fee");
    }

    let updated: Awaited<ReturnType<PrismaService['placement']['update']>>;
    let recomputed: Awaited<ReturnType<PlacementService['recomputeUnpaidFee']>> | null = null;
    if (diff.changedFields.includes('agreedSalary') && !record.paidAt) {
      // Before payment: the fee, its GST and the pending payment request follow the new salary.
      recomputed = await this.recomputeUnpaidFee(record.id as string, updates.agreedSalary as number);
      updated = recomputed.placement;
    } else {
      const data: Record<string, unknown> = {};
      for (const key of diff.changedFields) {
        data[key] = updates[key];
      }
      updated = await this.prisma.placement.update({
        where: { id: record.id as string },
        data,
      });
    }
    if (recomputed) {
      await this.auditService.log({
        actorId: editActor.id,
        action: 'placement.fee_recomputed',
        entityType: 'placement',
        entityCode: updated.code,
        before: recomputed.before,
        after: recomputed.after,
        changedFields: ['agreedSalary', 'placementFee', 'gstAmount', ...(recomputed.paymentId ? ['expectedAmountPaise'] : [])],
        reason: reason ?? 'Agreed salary changed before payment',
        city: updated.city,
      });
      // The owner gets the request again with the new amount (the pay page already shows it), on the
      // same number as when it was made: the branch contact for a branch vacancy (M1-R3).
      if (recomputed.paymentId) {
        await this.resendPaymentLink(updated.id).catch(() => undefined);
      }
    }

    await this.editPolicyService.logEdit({
      actorId: editActor.id,
      entityType: 'placement',
      entityCode: record.code as string,
      diff,
      reason,
      city: record.city as string | undefined,
    });

    return updated;
  }

  private async getPolicy() {
    return this.pricingService.current();
  }

  /**
   * M1: the agreed salary of a placement not paid yet changed (CEO only). In one
   * transaction — placement locked first, then its pending payment — the fee and
   * GST are worked out again at the percentages frozen on the placement, and the
   * pending UPI request's amount follows. Refused for a replacement (its fee is the
   * salary difference in the chain: cancel it and record the new salary), and when
   * the payer already started a card payment or says they paid the old amount.
   */
  private async recomputeUnpaidFee(placementId: string, agreedSalary: number) {
    const policy = await this.getPolicy();
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Placement" WHERE "id" = ${placementId} FOR UPDATE`);
      const placement = await tx.placement.findUniqueOrThrow({ where: { id: placementId } });
      if (placement.paidAt) throw new ConflictException('The fee for this placement was just paid: change the salary again to record it without a fee change');
      if (placement.rootPlacementId && placement.rootPlacementId !== placement.id) {
        throw new ConflictException("A replacement's fee is the salary difference in its chain: cancel it and record the new salary instead");
      }
      const pendingIds = await tx.payment.findMany({
        where: { placementId, type: 'placement_fee', status: 'pending' },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      // M1-R2: lock each pending request, then read it again: a card start or a UTR hint that
      // landed before the lock is seen.
      const pending: { id: string; gatewayReference: string | null; payerUtrHint: string | null; amount: number; expectedAmountPaise: number | null; status: string }[] = [];
      for (const { id } of pendingIds) {
        await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Payment" WHERE "id" = ${id} FOR UPDATE`);
        const fresh = await tx.payment.findUniqueOrThrow({
          where: { id },
          select: { id: true, gatewayReference: true, payerUtrHint: true, amount: true, expectedAmountPaise: true, status: true },
        });
        if (fresh.status === 'pending') pending.push(fresh);
      }
      for (const payment of pending) {
        if (payment.gatewayReference || payment.payerUtrHint) {
          throw new ConflictException('The owner has started paying the old amount (card or UPI reference): wait for the bank before changing the salary');
        }
      }
      const feePercent = placement.feePercentAtCreation ?? policy.placementFeePercent;
      const gstPercent = placement.gstPercentAtCreation ?? policy.gstPercent;
      // 1 Dec 2026: a ₹499 first hire's fee does not follow the salary; a 15% first hire owes the fee less the ₹499 paid.
      const placementFee = placement.firstHirePlan === 'starter' ? placement.placementFee : calculatePlacementFee(agreedSalary, feePercent);
      const gstAmount = placement.firstHirePlan === 'starter' ? placement.gstAmount : calculateGst(placementFee, gstPercent);
      const owed = Math.max(0, placementFee + gstAmount - placement.firstHireCreditPaise);
      const updated = await tx.placement.update({ where: { id: placementId }, data: { agreedSalary, placementFee, gstAmount } });
      const payment = pending[0] ?? null;
      if (payment) {
        await tx.payment.update({ where: { id: payment.id }, data: { amount: owed, expectedAmountPaise: owed } });
      }
      return {
        placement: updated,
        paymentId: payment?.id ?? null,
        before: { agreedSalary: placement.agreedSalary, placementFee: placement.placementFee, gstAmount: placement.gstAmount, ...(payment ? { expectedAmountPaise: payment.expectedAmountPaise } : {}) },
        after: { agreedSalary, placementFee, gstAmount, ...(payment ? { expectedAmountPaise: owed } : {}) },
      };
    });
  }

  async createAwaitingPaymentFromInterview(interviewId: string, now: Date) {
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Interview" WHERE "id" = ${interviewId} FOR UPDATE`);
      const interview = await tx.interview.findUnique({
        where: { id: interviewId },
        include: { business: true, jobSeeker: true, vacancy: true },
      });
      if (!interview || interview.result !== 'selected' || interview.status !== 'completed' || !interview.resultRecordedAt) {
        throw new BadRequestException('A completed selected interview is required to create a placement');
      }

      const existing = await tx.placement.findUnique({
        where: { interviewId },
        include: { payments: true, business: true, jobSeeker: true, vacancy: true },
      });
      if (existing) {
        const payment = existing.payments.find((row) => row.type === 'placement_fee');
        return {
          placement: existing, payment, paymentLink: null, existing: true,
          totalAmount: existing.placementFee + existing.gstAmount,
          actorId: existing.createdByStaffId ?? interview.proposedByStaffId,
        };
      }

      const agreement = await tx.businessAgreement.findFirst({
        where: { businessId: interview.businessId },
        orderBy: [{ signedAt: 'desc' }, { createdAt: 'desc' }],
      });
      if (!agreement) {
        throw new BadRequestException('A signed business agreement is required before a selected interview can create a placement');
      }
      if (!interview.selectedSalaryPaise || !interview.selectedJoiningDate) {
        throw new BadRequestException('The selected interview must include salary and joining date');
      }

      if (interview.vacancy.replacementForPlacementId) {
        const droppedPlacement = await tx.placement.findUniqueOrThrow({
          where: { id: interview.vacancy.replacementForPlacementId },
        });
        const rootId = droppedPlacement.rootPlacementId ?? droppedPlacement.id;
        const rootPlacement = await tx.placement.findUniqueOrThrow({
          where: { id: rootId },
        });

        if (rootPlacement.guaranteeEndedReason) {
          throw new BadRequestException(
            `Guarantee has ended for this placement: ${rootPlacement.guaranteeEndedReason}`,
          );
        }

        // D2 (rev 176): replacing a selected candidate who never joined does not use up a free
        // replacement — it takes the same place in the chain and is not counted.
        const neverJoinedSwap = !droppedPlacement.joinedDate;
        const previousReplacements = await tx.placement.count({
          where: { rootPlacementId: rootId, replacementNumber: { gt: 0 }, countsAsReplacement: true },
        });
        const replacementNumber = neverJoinedSwap ? droppedPlacement.replacementNumber : previousReplacements + 1;
        const policy = await this.getPolicy();
        if (!neverJoinedSwap && replacementNumber > policy.maxFreeReplacements) {
          throw new BadRequestException(
            `A third replacement is refused; maximum free replacements is ${policy.maxFreeReplacements}`,
          );
        }

        // D3 (rev 181): a replacement hired above the HIGHEST salary the business already paid a fee on in
        // this chain (the first placement, and any salary difference paid since) pays the fee percent of the
        // positive difference plus GST before release. ₹25,000 (fee) → ₹20,000 → ₹25,000: nothing more;
        // ₹12,000 → ₹14,000 (difference paid) → ₹15,000: a fee on ₹1,000.
        const paidInChain = await tx.placement.findMany({
          where: { rootPlacementId: rootId, salaryUpgradeDifferencePaise: { not: null }, paidAt: { not: null }, status: { not: 'cancelled' } },
          select: { agreedSalary: true },
        });
        const highestPaidSalary = Math.max(rootPlacement.agreedSalary, ...(paidInChain ?? []).map((p) => p.agreedSalary));
        const upgradeDifference = Math.max(0, interview.selectedSalaryPaise - highestPaidSalary);
        const upgradeFee = upgradeDifference > 0 ? calculatePlacementFee(upgradeDifference, rootPlacement.feePercentAtCreation ?? agreement.feePercent) : 0;
        const upgradeGst = upgradeFee > 0 ? calculateGst(upgradeFee, rootPlacement.gstPercentAtCreation ?? agreement.gstPercent) : 0;
        const upgradeDue = upgradeFee > 0;

        const id = randomUUID();
        const code = await this.idService.generateCode('placement');
        const placement = await tx.placement.create({
          data: {
            id,
            code,
            city: interview.vacancy.city,
            vacancyId: interview.vacancyId,
            jobSeekerId: interview.jobSeekerId,
            businessId: interview.businessId,
            createdByStaffId: interview.proposedByStaffId,
            interviewId: interview.id,
            selectedAt: now,
            paymentDueAt: upgradeDue ? new Date(now.getTime() + policy.placementPaymentDueHours * 60 * 60 * 1000) : null,
            paidAt: upgradeDue ? null : now,
            joiningDate: interview.selectedJoiningDate,
            rootPlacementId: rootId,
            replacementNumber,
            countsAsReplacement: !neverJoinedSwap,
            // The highest salary already paid a fee on in the chain (the invoice line says "more than" this).
            replacedSalaryPaise: highestPaidSalary,
            salaryUpgradeDifferencePaise: upgradeDue ? upgradeDifference : null,
            feePercentAtCreation: rootPlacement.feePercentAtCreation,
            gstPercentAtCreation: rootPlacement.gstPercentAtCreation,
            agreedSalary: interview.selectedSalaryPaise,
            placementFee: upgradeFee,
            gstAmount: upgradeGst,
            // Released (joining date confirmed) only once the difference is paid.
            status: upgradeDue ? 'awaiting_payment' : 'confirmed',
          },
          include: { business: true, jobSeeker: true, vacancy: true, payments: true },
        });

        await recordStatusChange(tx, {
          subjectType: 'placement',
          subjectId: placement.id,
          fromStatus: null,
          toStatus: upgradeDue ? 'awaiting_payment' : 'confirmed',
          changedByStaffId: interview.proposedByStaffId,
          changedAt: now,
          reason: upgradeDue ? 'replacement_salary_upgrade_payment_due' : neverJoinedSwap ? 'never_joined_replacement_selected' : 'free_replacement_selected',
        });

        // Job seeker becomes placed at selection — unless a salary-upgrade payment (D3) is due:
        // then the payment confirms the placement and places him (PaymentService.onPaymentSucceeded).
        if (!upgradeDue) {
          await tx.jobSeeker.update({
            where: { id: interview.jobSeekerId },
            data: { status: 'placed' },
          });
          await recordStatusChange(tx, {
            subjectType: 'job_seeker',
            subjectId: interview.jobSeekerId,
            fromStatus: 'active',
            toStatus: 'placed',
            changedByStaffId: interview.proposedByStaffId,
            changedAt: now,
            reason: 'placed_via_replacement',
          });
        }

        // Update replacement candidate row
        await tx.replacementCandidate.updateMany({
          where: { interviewId: interview.id },
          data: {
            status: 'accepted',
            acceptedAt: now,
          },
        });

        // Close the replacement vacancy
        await tx.vacancy.update({
          where: { id: interview.vacancyId },
          data: { status: 'filled' },
        });

        return {
          placement,
          totalAmount: upgradeFee + upgradeGst,
          existing: false,
          isReplacement: true,
          upgradeDue,
          actorId: interview.proposedByStaffId,
        };
      }

      const policy = await this.getPolicy();
      // 1 Dec 2026 (owner): a business on agreement v1.3 pays ₹499 for its first hire (no guarantee)
      // or 15% less that ₹499 (with the guarantee); every later hire is the usual fee.
      const firstHireBusiness = Boolean(interview.business?.firstHireRequired);
      // Two selections for the same business at once must not both count as its first hire: the
      // count and the create below run under a per-business lock (released with the transaction).
      if (firstHireBusiness) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`first-hire:${interview.businessId}`}))`;
      const earlierHires = firstHireBusiness
        ? await tx.placement.count({ where: { businessId: interview.businessId, status: { not: 'cancelled' } } })
        : 1;
      const firstHirePlan: FirstHirePlan | null = earlierHires === 0 ? (isFirstHirePlan(interview.business?.firstHirePlan) ? interview.business.firstHirePlan : 'starter') : null;
      let placementFee: number;
      let gstAmount: number;
      let totalAmount: number;
      let firstHireCreditPaise = 0;
      if (firstHirePlan) {
        // The ₹499 the business agreed to on signing (today's setting for one signed before it was stored).
        const agreedFirstHire = interview.business.firstHireFeePaise ?? policy.firstHireFeePaise;
        // What the business paid for its ₹499 (fee + GST when GST is on; owner, 4 Dec 2026). A ₹499
        // marked paid outside before such payments were recorded has no row: the agreed ₹499.
        const paidFirstHire = interview.business.firstHirePaidAt
          ? await tx.payment.findFirst({
            where: { businessId: interview.businessId, type: 'first_hire_fee', status: { in: ['succeeded', 'completed'] } },
            orderBy: { confirmedAt: 'desc' },
            select: { amount: true },
          })
          : null;
        const credit = interview.business.firstHirePaidAt ? (paidFirstHire?.amount ?? agreedFirstHire) : 0;
        // The ₹499 follows the GST setting like every fee (no forced 0%, owner 4 Dec 2026).
        const fee = firstHireFee({
          plan: firstHirePlan, salaryPaise: interview.selectedSalaryPaise, feePercent: agreement.feePercent,
          gstPercent: agreement.gstPercent, creditPaise: credit, firstHireFeePaise: agreedFirstHire,
        });
        placementFee = fee.placementFee;
        gstAmount = fee.gstAmount;
        totalAmount = fee.dueNow;
        firstHireCreditPaise = fee.creditPaise;
      } else {
        placementFee = calculatePlacementFee(interview.selectedSalaryPaise, agreement.feePercent);
        gstAmount = calculateGst(placementFee, agreement.gstPercent);
        totalAmount = placementFee + gstAmount;
      }
      const id = randomUUID();
      const code = await this.idService.generateCode('placement');
      const paymentDueAt = new Date(now.getTime() + policy.placementPaymentDueHours * 60 * 60 * 1000);
      const placement = await tx.placement.create({
        data: {
          id,
          code,
          city: interview.vacancy.city,
          vacancyId: interview.vacancyId,
          jobSeekerId: interview.jobSeekerId,
          businessId: interview.businessId,
          createdByStaffId: interview.proposedByStaffId,
          interviewId: interview.id,
          selectedAt: now,
          paymentDueAt,
          joiningDate: interview.selectedJoiningDate,
          rootPlacementId: id,
          replacementNumber: 0,
          feePercentAtCreation: agreement.feePercent,
          gstPercentAtCreation: agreement.gstPercent,
          agreedSalary: interview.selectedSalaryPaise,
          placementFee,
          gstAmount,
          firstHirePlan,
          firstHireCreditPaise,
          status: 'awaiting_payment',
        },
        include: { business: true, jobSeeker: true, vacancy: true, payments: true },
      });
      await recordStatusChange(tx, {
        subjectType: 'placement', subjectId: placement.id, fromStatus: null, toStatus: 'awaiting_payment',
        changedByStaffId: interview.proposedByStaffId, changedAt: now, reason: 'owner_selected_candidate',
      });
      return {
        placement, totalAmount, existing: false,
        actorId: interview.proposedByStaffId,
      };
    });

    if (created.isReplacement) {
      await this.auditService.log({
        action: created.upgradeDue ? 'placement.replacement_upgrade_payment_requested' : 'placement.replacement_confirmed',
        entityType: 'Placement',
        entityCode: created.placement.code,
        actorId: created.actorId,
        city: created.placement.city,
        after: {
          status: created.placement.status,
          rootPlacementId: created.placement.rootPlacementId,
          replacementNumber: created.placement.replacementNumber,
          countsAsReplacement: created.placement.countsAsReplacement,
          salaryUpgradeDifferencePaise: created.placement.salaryUpgradeDifferencePaise ?? null,
          placementFee: created.placement.placementFee,
          gstAmount: created.placement.gstAmount,
        },
      });
      if (!created.upgradeDue) {
        return {
          ...created.placement,
          payment: null,
        };
      }
      // D3: the salary-upgrade difference is collected like a placement fee (UPI request, Finance sees it).
      const upgradeBranch = created.placement.vacancy?.branchId
        ? await this.prisma.businessBranch.findUnique({ where: { id: created.placement.vacancy.branchId } })
        : null;
      const upgradeRequest = await this.upiCollectionService.createRequest({
        type: 'replacement_upgrade',
        subjectType: 'placement',
        subjectId: created.placement.id,
        amountPaise: created.totalAmount,
        city: created.placement.city,
        businessId: created.placement.businessId,
        placementId: created.placement.id,
        notifySubjectType: 'business',
        notifySubjectId: created.placement.businessId,
        notifyRecipientPhone: upgradeBranch?.contactPersonPhone,
      });
      const upgradePayment = await this.prisma.payment.findUnique({ where: { id: upgradeRequest.paymentId } });
      return {
        ...created.placement,
        payment: upgradePayment ? {
          id: upgradePayment.id,
          code: upgradePayment.code,
          amount: upgradePayment.amount,
          status: upgradePayment.status,
          paymentLink: upgradeRequest.paymentLink,
          gatewayReference: upgradePayment.gatewayReference,
          upiReference: upgradePayment.upiReference,
          // INF-1: what opens the pay page (P05b); the UPI reference no longer does.
          payPageToken: await ensurePayPageToken(this.prisma, upgradePayment.id),
        } : null,
      };
    }

    let payment = created.placement.payments?.find((p) => p.type === 'placement_fee') ?? null;
    let paymentLink: string | null = null;

    if (!created.existing && created.totalAmount === 0) {
      // 1 Dec 2026: a first hire fully covered by the ₹499 paid after signing (the ₹499 plan) is
      // confirmed straight away, through the usual fee-paid path (worker's details released,
      // joining confirmed, invoice), with a ₹0 request marked as covered by that payment.
      payment = await this.prisma.payment.create({
        data: {
          code: await this.idService.generateCode('payment'),
          city: created.placement.city,
          type: 'placement_fee',
          amount: 0,
          expectedAmountPaise: 0,
          status: 'pending',
          method: 'upi_direct',
          subjectType: 'placement',
          subjectId: created.placement.id,
          placementId: created.placement.id,
          businessId: created.placement.businessId,
          approvalNote: 'Covered by the ₹499 first-hire payment',
        },
      });
      await this.paymentService.onPaymentSucceeded(payment.id, { confirmedAt: now, confirmedBy: 'first_hire_credit' });
      payment = await this.prisma.payment.findUnique({ where: { id: payment.id } });
      await this.auditService.log({
        action: 'placement.first_hire_covered', entityType: 'Placement', entityCode: created.placement.code,
        actorId: created.actorId, city: created.placement.city,
        after: { firstHirePlan: created.placement.firstHirePlan, placementFee: created.placement.placementFee, firstHireCreditPaise: created.placement.firstHireCreditPaise, paymentId: payment?.id },
      });
    } else if (!created.existing) {
      const branchId = created.placement.vacancy?.branchId;
      const branch = branchId
        ? await this.prisma.businessBranch.findUnique({ where: { id: branchId } })
        : null;
      const upiRequest = await this.upiCollectionService.createRequest({
        type: 'placement_fee',
        subjectType: 'placement',
        subjectId: created.placement.id,
        amountPaise: created.totalAmount,
        city: created.placement.city,
        businessId: created.placement.businessId,
        placementId: created.placement.id,
        notifySubjectType: 'business',
        notifySubjectId: created.placement.businessId,
        notifyRecipientPhone: branch?.contactPersonPhone,
      });
      payment = await this.prisma.payment.findUnique({ where: { id: upiRequest.paymentId } });
      paymentLink = upiRequest.paymentLink;

      await this.auditService.log({
        action: 'placement.awaiting_payment_created', entityType: 'Placement', entityCode: created.placement.code,
        actorId: created.actorId, city: created.placement.city,
        after: {
          status: created.placement.status, interviewId, selectedAt: now.toISOString(),
          paymentDueAt: created.placement.paymentDueAt?.toISOString(), agreedSalary: created.placement.agreedSalary,
          feePercentAtCreation: created.placement.feePercentAtCreation,
          gstPercentAtCreation: created.placement.gstPercentAtCreation,
          placementFee: created.placement.placementFee, gstAmount: created.placement.gstAmount,
          paymentId: payment?.id,
        },
      });
    }
    const effectivePayment = payment ?? created.payment;
    return {
      ...created.placement,
      payment: effectivePayment ? {
        id: effectivePayment.id,
        code: effectivePayment.code,
        amount: effectivePayment.amount,
        status: effectivePayment.status,
        paymentLink: paymentLink ?? created.paymentLink,
        gatewayReference: effectivePayment.gatewayReference,
        upiReference: effectivePayment.upiReference,
        payPageToken: await ensurePayPageToken(this.prisma, effectivePayment.id),
      } : null,
    };
  }

  async processPaymentDeadlines(now = new Date()) {
    const due = await this.prisma.placement.findMany({
      where: { status: 'awaiting_payment', paymentDueAt: { lte: now } },
      include: { business: true },
      orderBy: { paymentDueAt: 'asc' },
    });
    let raised = 0;
    for (const placement of due) {
      const existing = await this.prisma.reviewFlag.findFirst({
        where: { kind: 'payment_overdue', subjectType: 'placement', subjectId: placement.id },
        select: { id: true },
      });
      if (existing) continue;
      if (!this.reviewFlags) throw new Error('ReviewFlagService is required to process placement payment deadlines');
      await this.reviewFlags.raise({
        kind: 'payment_overdue', subjectType: 'placement', subjectId: placement.id,
        raisedForStaffId: placement.business.accountAgentId ?? placement.business.leadCreatedByStaffId,
        details: { placementId: placement.id, businessId: placement.businessId, paymentDueAt: placement.paymentDueAt?.toISOString() },
      });
      raised += 1;
    }
    return { raised };
  }

  async resendPaymentLink(placementId: string, channel?: 'whatsapp' | 'sms') {
    const placement = await this.prisma.placement.findFirst({
      where: {
        OR: [{ id: placementId }, { code: placementId }],
      },
      include: {
        business: true,
        vacancy: true,
      },
    });
    if (!placement) {
      throw new NotFoundException(`Placement '${placementId}' not found`);
    }
    const payment = await this.prisma.payment.findFirst({
      where: {
        placementId: placement.id,
        status: 'pending',
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!payment) {
      throw new NotFoundException(`No pending payment found for placement '${placement.code}'`);
    }
    if (!this.upiCollectionService) {
      throw new BadRequestException('UpiCollectionService is not configured');
    }
    const branchId = placement.vacancy?.branchId;
    const branch = branchId
      ? await this.prisma.businessBranch.findUnique({ where: { id: branchId } })
      : null;
    return this.upiCollectionService.resendRequest(payment.id, 'business', placement.businessId, branch?.contactPersonPhone, channel);
  }

  async recordJoined(id: string, _dto?: RecordJoinedDto, actorId?: string, now = new Date()) {
    if (!actorId) {
      throw new BadRequestException('actorId is required');
    }
    const actor = await this.prisma.staff.findUnique({
      where: { id: actorId },
    });
    if (!actor) {
      throw new NotFoundException(`Staff '${actorId}' not found`);
    }

    const placement = await this.prisma.placement.findFirst({
      where: {
        OR: [{ id }, { code: id }],
      },
      include: {
        business: true,
        jobSeeker: true,
        vacancy: true,
      },
    });
    if (!placement) {
      throw new NotFoundException(`Placement '${id}' not found`);
    }

    if (actor && actor.role === 'field_agent' && placement.business.accountAgentId !== actor.id) {
      throw new ForbiddenException('Field agents may only manage placements for their account businesses');
    }

    if (placement.status !== 'confirmed') {
      throw new BadRequestException(
        `Placement must be in 'confirmed' status to record joining. Current status: '${placement.status}'`,
      );
    }

    if (!placement.joiningDate) {
      throw new BadRequestException('Placement does not have a confirmed joining date');
    }

    if (now.getTime() < placement.joiningDate.getTime()) {
      throw new BadRequestException(
        `Cannot record joining before the joining date (${placement.joiningDate.toISOString()})`,
      );
    }

    // Both worker and business joining confirmation calls must be answered and made on or after joiningDate
    const workerCall = await this.prisma.callRecord.findFirst({
      where: {
        subjectType: 'job_seeker',
        subjectId: placement.jobSeekerId,
        purpose: 'joining_confirmation',
        answered: true,
        OR: [
          { relatedId: placement.id },
          { relatedId: null },
        ],
        AND: [
          {
            OR: [
              { startedAt: { gte: placement.joiningDate } },
              { answeredAt: { gte: placement.joiningDate } },
              { createdAt: { gte: placement.joiningDate } },
            ],
          },
        ],
      },
      orderBy: [{ startedAt: 'desc' }, { createdAt: 'desc' }],
    });

    const businessCall = await this.prisma.callRecord.findFirst({
      where: {
        subjectType: 'business',
        subjectId: placement.businessId,
        purpose: 'joining_confirmation',
        answered: true,
        OR: [
          { relatedId: placement.id },
          { relatedId: null },
        ],
        AND: [
          {
            OR: [
              { startedAt: { gte: placement.joiningDate } },
              { answeredAt: { gte: placement.joiningDate } },
              { createdAt: { gte: placement.joiningDate } },
            ],
          },
        ],
      },
      orderBy: [{ startedAt: 'desc' }, { createdAt: 'desc' }],
    });

    if (!workerCall && !businessCall) {
      throw new BadRequestException(
        'Both worker and business joining confirmation calls are missing or unanswered',
      );
    }
    if (!workerCall) {
      throw new BadRequestException(
        'Worker joining confirmation call is missing or was not answered',
      );
    }
    if (!businessCall) {
      throw new BadRequestException(
        'Business joining confirmation call is missing or was not answered',
      );
    }

    // joinedDate = the day both were confirmed — never a date typed by an agent
    const workerCallTime = workerCall.answeredAt ?? workerCall.startedAt ?? workerCall.createdAt;
    const businessCallTime = businessCall.answeredAt ?? businessCall.startedAt ?? businessCall.createdAt;
    const joinedDate = new Date(Math.max(workerCallTime.getTime(), businessCallTime.getTime()));

    const before = {
      status: placement.status,
      joinedDate: placement.joinedDate,
      joiningWorkerCallId: placement.joiningWorkerCallId,
      joiningBusinessCallId: placement.joiningBusinessCallId,
    };

    const updated = await this.prisma.$transaction(async (tx) => {
      const up = await tx.placement.update({
        where: { id: placement.id },
        data: {
          status: 'active',
          joinedDate,
          joiningWorkerCallId: workerCall.id,
          joiningBusinessCallId: businessCall.id,
        },
        include: {
          business: true,
          jobSeeker: true,
          vacancy: true,
        },
      });

      await recordStatusChange(tx, {
        subjectType: 'placement',
        subjectId: placement.id,
        fromStatus: placement.status,
        toStatus: 'active',
        changedByStaffId: actor?.id ?? null,
      });

      return up;
    });

    await this.auditService.log({
      action: 'placement_joined',
      entityType: 'Placement',
      entityCode: placement.code,
      actorId: actor.id,
      city: placement.city,
      before,
      after: {
        status: updated.status,
        joinedDate: updated.joinedDate,
        joiningWorkerCallId: updated.joiningWorkerCallId,
        joiningBusinessCallId: updated.joiningBusinessCallId,
      },
    });

    // Phase 6 Task 1: Trigger referral payout if candidate was referred (PricingPolicy.referralPayoutPaise on joining; ₹150 from 28 Nov)
    if (updated.jobSeeker?.referredById) {
      await this.paymentService.createReferralPayout(updated.id, actor.id);
    }

    // Phase 18 Task 4: Automatically send payout details link to worker if no account
    if (this.paymentService?.sendPayoutDetailsLinkIfNoAccount) {
      await this.paymentService.sendPayoutDetailsLinkIfNoAccount(
        'job_seeker',
        updated.jobSeekerId,
        actor.id,
        actor.role,
      );
    }

    return updated;
  }

  async completeDay60Placements(now = new Date()): Promise<number> {
    const policy = await this.pricingService.current();
    const windowDays = policy.replacementWindowDays;

    const activePlacements = await this.prisma.placement.findMany({
      where: {
        status: 'active',
        joinedDate: { not: null },
      },
      include: {
        business: true,
      },
    });

    let completedCount = 0;

    for (const placement of activePlacements) {
      if (placement.guaranteeEndedReason) {
        continue;
      }

      let rootJoinedDate = placement.joinedDate;
      if (placement.rootPlacementId && placement.rootPlacementId !== placement.id) {
        const root = await this.prisma.placement.findUnique({
          where: { id: placement.rootPlacementId },
          select: { joinedDate: true, guaranteeEndedReason: true, status: true },
        });
        if (root?.guaranteeEndedReason || root?.status === 'guarantee_ended') {
          continue;
        }
        // D2: a root who never joined — the guarantee runs from the first worker who did.
        const chainStart = root?.joinedDate ?? (root ? await this.firstJoinedInChain(placement.rootPlacementId) : null);
        if (chainStart) {
          rootJoinedDate = chainStart;
        }
      }

      if (!rootJoinedDate) {
        continue;
      }

      // Check open claims
      const openClaim = await this.prisma.replacementClaim.findFirst({
        where: {
          placementId: placement.id,
          decision: null,
        },
      });
      if (openClaim) {
        continue;
      }

      const expiryThreshold = new Date(rootJoinedDate.getTime() + windowDays * 24 * 60 * 60 * 1000);
      if (now.getTime() >= expiryThreshold.getTime()) {
        await this.prisma.$transaction(async (tx) => {
          await tx.placement.update({
            where: { id: placement.id },
            data: { status: 'completed' },
          });

          await recordStatusChange(tx, {
            subjectType: 'placement',
            subjectId: placement.id,
            fromStatus: 'active',
            toStatus: 'completed',
            changedByStaffId: null,
            reason: 'replacement_guarantee_window_completed',
          });
        });

        // The daily job: the System's, never the CEO's (CEO check 5 Dec 2026).
        const systemStaff = { id: SYSTEM_ACTOR_ID };
        {
          await this.auditService.log({
            action: 'placement_completed',
            entityType: 'Placement',
            entityCode: placement.code,
            actorId: systemStaff.id,
            city: placement.city,
            before: { status: 'active' },
            after: { status: 'completed' },
          });
        }

        completedCount++;
      }
    }

    return completedCount;
  }

  /**
   * CEO check 5 Dec 2026 (NB-15): a ₹499 recorded as paid outside the app before 4 Dec only marked
   * the business (firstHirePaidOutside) and made no payment, so it was missing from Money in, the
   * revenue and the books. Since 4 Dec it is recorded as a payment (FirstHireService.recordPaidOutside);
   * this gives the older ones the same payment, once: dated when it was recorded, "other" as how it
   * was paid (the note is in the audit log), its own invoice, attributed to the System. A business
   * that already has a received ₹499 payment is skipped, so it is counted once. Daily (joining-reward
   * job) and when the worker starts.
   */
  async recordEarlierPaidOutsideFirstHires(now = new Date()): Promise<number> {
    const businesses = await this.prisma.business.findMany({
      where: {
        firstHirePaidOutside: true,
        firstHirePaidAt: { not: null },
        payments: { none: { type: 'first_hire_fee', status: { in: ['succeeded', 'completed'] } } },
      },
      select: { id: true, code: true, city: true, firstHirePaidAt: true, firstHireFeePaise: true },
    });
    if (!businesses.length) return 0;
    const policy = await this.pricingService.current();
    let recorded = 0;
    for (const business of businesses) {
      const agreement = await this.prisma.businessAgreement.findFirst({ where: { businessId: business.id }, orderBy: { signedAt: 'desc' }, select: { gstPercent: true } });
      // C2-30 (CEO check 5 Dec 2026): the payment is the ₹499 that was received, GST inside it.
      const amount = firstHirePaidOutsideAmount(business.firstHireFeePaise ?? policy.firstHireFeePaise, paidOutsideGstPercent(policy.gstPercent, agreement?.gstPercent));
      const paidAt = business.firstHirePaidAt as Date;
      const [code, invoiceCode] = [await this.idService.generateCode('payment'), await this.idService.generateCode('invoice')];
      const payment = await this.prisma.$transaction(async (tx) => {
        const already = await tx.payment.findFirst({ where: { businessId: business.id, type: 'first_hire_fee', status: { in: ['succeeded', 'completed'] } }, select: { id: true } });
        if (already) return null;
        const created = await tx.payment.create({
          data: {
            code,
            city: business.city,
            type: 'first_hire_fee',
            amount: amount.amountPaise,
            expectedAmountPaise: amount.amountPaise,
            status: 'succeeded',
            method: 'other',
            subjectType: 'business',
            subjectId: business.id,
            businessId: business.id,
            confirmedBy: FIRST_HIRE_OUTSIDE_CONFIRMED_BY,
            confirmedAt: paidAt,
            paidAt,
            approvalNote: 'Recorded as paid outside the app before 4 Dec 2026 (how it was paid is in the audit log)',
            invoiceCode,
            invoiceFeePaise: amount.feePaise,
            invoiceGstPaise: amount.gstPaise,
          },
        });
        await recordStatusChange(tx, { subjectType: 'payment', subjectId: created.id, fromStatus: null, toStatus: 'succeeded', changedByStaffId: null, reason: 'first_hire_paid_outside_earlier', changedAt: now });
        return created;
      });
      if (!payment) continue;
      await this.auditService.log({
        action: 'business.first_hire_paid_outside_recorded', entityType: 'Business', entityCode: business.code, actorId: SYSTEM_ACTOR_ID, city: business.city,
        after: { paymentCode: payment.code, invoiceCode, amountPaise: payment.amount, paidAt: paidAt.toISOString() },
      });
      recorded += 1;
    }
    return recorded;
  }

  /**
   * C2-30 (CEO check 5 Dec 2026): before this fix a ₹499 recorded as paid outside the app (the
   * backfill above, and FirstHireService.recordPaidOutside) was stored as the ₹499 PLUS GST at the
   * agreement's rate (V Stylish: ₹588.82 = ₹499 + ₹89.82), although ₹499 was received. This puts
   * such rows back to the money received: amount = the agreed ₹499, the invoice's fee and GST split
   * INSIDE it at the same rate (₹422.88 + ₹76.12 at 18%; all fee at 0%). Money in, the GST ledger,
   * "GST to remit" and "Received" read these rows, so they follow.
   * Only rows that are exactly "₹499 + GST on top" and recorded outside are touched, so it is
   * idempotent (a corrected row is ₹499 and no longer matches) and safe on any site. A row already
   * linked to a bank credit (which needs equal amounts) or in a closed month is left alone and
   * logged. Audited as the System, with before and after. Daily (joining-reward job) and at start.
   */
  async correctPaidOutsideFirstHireAmounts(now = new Date()): Promise<number> {
    const rows = await this.prisma.payment.findMany({
      where: { type: 'first_hire_fee', confirmedBy: FIRST_HIRE_OUTSIDE_CONFIRMED_BY, status: { in: ['succeeded', 'completed'] }, businessId: { not: null } },
      select: {
        id: true, code: true, amount: true, invoiceCode: true, invoiceFeePaise: true, invoiceGstPaise: true, confirmedAt: true, paidAt: true, city: true,
        bankCredit: { select: { id: true } },
        business: { select: { id: true, code: true, firstHireFeePaise: true } },
      },
    });
    if (!rows.length) return 0;
    const policy = await this.pricingService.current();
    let corrected = 0;
    for (const row of rows) {
      const business = row.business;
      if (!business) continue;
      const agreed = business.firstHireFeePaise ?? policy.firstHireFeePaise;
      const agreement = await this.prisma.businessAgreement.findFirst({ where: { businessId: business.id }, orderBy: { signedAt: 'desc' }, select: { gstPercent: true } });
      // What the old code wrote: the ₹499 + GST at the agreement's rate, on top.
      const wrong = firstHireRequestAmount(agreed, agreement?.gstPercent ?? policy.gstPercent);
      // What is right: the ₹499 received, GST inside it only once Laboura is GST-registered.
      const gstPercent = paidOutsideGstPercent(policy.gstPercent, agreement?.gstPercent);
      // Only the exact "₹499 + GST on top" the old code wrote; anything else was typed by a person.
      if (wrong.gstPaise <= 0 || row.amount !== wrong.amountPaise) continue;
      if (row.bankCredit) {
        this.logger.warn(`C2-30: ${row.code} is linked to a bank credit; not corrected automatically`);
        continue;
      }
      const dated = row.confirmedAt ?? row.paidAt ?? now;
      const month = istMonth(dated);
      const closed = await this.prisma.monthClose.findUnique({ where: { month }, select: { status: true } });
      if (closed?.status === 'closed') {
        this.logger.warn(`C2-30: ${row.code} is in closed month ${month}; not corrected automatically`);
        continue;
      }
      const right = firstHirePaidOutsideAmount(agreed, gstPercent);
      // Codex on #287: a placement that took the old amount as its credit changes too — audited with it.
      const placementChanges: Array<{ id: string; code: string; before: Record<string, number | null>; after: Record<string, number | null> }> = [];
      const changed = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.payment.updateMany({
          where: { id: row.id, amount: row.amount, confirmedBy: FIRST_HIRE_OUTSIDE_CONFIRMED_BY },
          data: {
            amount: right.amountPaise,
            expectedAmountPaise: right.amountPaise,
            invoiceFeePaise: row.invoiceCode ? right.feePaise : row.invoiceFeePaise,
            invoiceGstPaise: row.invoiceCode ? right.gstPaise : row.invoiceGstPaise,
          },
        });
        if (updated.count !== 1) return false;
        // A ₹499 plan placement that took the old amount as its credit is put to the same money.
        const placements = await tx.placement.findMany({
          where: { businessId: business.id, firstHirePlan: { not: null }, firstHireCreditPaise: row.amount },
          select: { id: true, code: true, firstHirePlan: true, placementFee: true, gstAmount: true, firstHireCreditPaise: true },
        });
        for (const placement of placements) {
          const starter = placement.firstHirePlan === 'starter' && placement.placementFee + placement.gstAmount === row.amount;
          const inside = gstInside(right.amountPaise, gstPercent);
          await tx.placement.update({
            where: { id: placement.id },
            data: {
              firstHireCreditPaise: right.amountPaise,
              placementFee: starter ? inside.feePaise : placement.placementFee,
              gstAmount: starter ? inside.gstPaise : placement.gstAmount,
            },
          });
          placementChanges.push({
            id: placement.id,
            code: placement.code,
            before: { firstHireCreditPaise: placement.firstHireCreditPaise, placementFee: placement.placementFee, gstAmount: placement.gstAmount },
            after: { firstHireCreditPaise: right.amountPaise, placementFee: starter ? inside.feePaise : placement.placementFee, gstAmount: starter ? inside.gstPaise : placement.gstAmount },
          });
        }
        return true;
      });
      if (!changed) continue;
      await this.auditService.log({
        action: 'payment.first_hire_paid_outside_corrected', entityType: 'Payment', entityCode: row.code, actorId: SYSTEM_ACTOR_ID, city: row.city,
        before: { amountPaise: row.amount, invoiceFeePaise: row.invoiceFeePaise, invoiceGstPaise: row.invoiceGstPaise, placements: placementChanges.map((p) => ({ id: p.id, code: p.code, ...p.before })) },
        after: { amountPaise: right.amountPaise, invoiceFeePaise: row.invoiceCode ? right.feePaise : row.invoiceFeePaise, invoiceGstPaise: row.invoiceCode ? right.gstPaise : row.invoiceGstPaise, businessCode: business.code, invoiceCode: row.invoiceCode, placements: placementChanges.map((p) => ({ id: p.id, code: p.code, ...p.after })) },
        changedFields: ['amount', 'expectedAmountPaise', 'invoiceFeePaise', 'invoiceGstPaise', ...(placementChanges.length ? ['placement.firstHireCreditPaise', 'placement.placementFee', 'placement.gstAmount'] : [])],
        reason: 'C2-30: a ₹499 paid outside the app is the money received (GST inside it), not ₹499 + GST',
      });
      corrected += 1;
    }
    return corrected;
  }

  /**
   * C2-31 (CEO check 5 Dec 2026): every ₹499 first hire received has exactly one invoice. One paid
   * before invoices were issued on payments (Sri Sai, 2 Dec) had none. This gives each received
   * ₹499 without an invoice code its invoice: the fee and GST inside what was paid (in the app:
   * the ₹499 first, the rest its GST; recorded outside: GST inside at the agreement's rate).
   * Idempotent: only rows with no invoice code, claimed with `invoiceCode: null`. A closed month is
   * left alone (logged). Audited as the System. Daily (joining-reward job) and at start.
   */
  async issueMissingFirstHireInvoices(): Promise<number> {
    const rows = await this.prisma.payment.findMany({
      where: { type: 'first_hire_fee', status: { in: ['succeeded', 'completed'] }, invoiceCode: null, businessId: { not: null } },
      select: { id: true, code: true, amount: true, confirmedAt: true, paidAt: true, createdAt: true, confirmedBy: true, city: true, business: { select: { id: true, code: true, firstHireFeePaise: true } } },
    });
    if (!rows.length) return 0;
    let issued = 0;
    for (const row of rows) {
      if (!row.business) continue;
      const dated = row.confirmedAt ?? row.paidAt ?? row.createdAt;
      const closed = await this.prisma.monthClose.findUnique({ where: { month: istMonth(dated) }, select: { status: true } });
      if (closed?.status === 'closed') {
        this.logger.warn(`C2-31: ${row.code} has no invoice but its month is closed; not issued automatically`);
        continue;
      }
      let split: { feePaise: number; gstPaise: number };
      if (row.confirmedBy === FIRST_HIRE_OUTSIDE_CONFIRMED_BY) {
        const agreement = await this.prisma.businessAgreement.findFirst({ where: { businessId: row.business.id }, orderBy: { signedAt: 'desc' }, select: { gstPercent: true } });
        split = gstInside(row.amount, paidOutsideGstPercent((await this.pricingService.current()).gstPercent, agreement?.gstPercent));
      } else {
        split = splitFirstHireCredit(row.amount, row.business.firstHireFeePaise);
      }
      const invoiceCode = await this.idService.generateCode('invoice');
      const claimed = await this.prisma.payment.updateMany({
        where: { id: row.id, invoiceCode: null },
        data: { invoiceCode, invoiceFeePaise: split.feePaise, invoiceGstPaise: split.gstPaise },
      });
      if (claimed.count !== 1) continue;
      await this.auditService.log({
        action: 'payment.first_hire_invoice_issued', entityType: 'Payment', entityCode: row.code, actorId: SYSTEM_ACTOR_ID, city: row.city,
        before: { invoiceCode: null },
        after: { invoiceCode, invoiceFeePaise: split.feePaise, invoiceGstPaise: split.gstPaise, businessCode: row.business.code },
        changedFields: ['invoiceCode', 'invoiceFeePaise', 'invoiceGstPaise'],
        reason: 'C2-31: a ₹499 first hire paid before invoices were issued on payments gets its own invoice',
      });
      issued += 1;
    }
    return issued;
  }

  /**
   * 1 Dec 2026 (owner): the ₹499 first-hire payment is refunded in full when no one was selected
   * within Settings' firstHireRefundDays (15) of the payment, unless the business turned down
   * firstHireRefundTurnDowns (2) suitable people. Raised once per business as a refund waiting for
   * Finance or the CEO, who release it by hand like every refund. Daily (joining-reward job).
   */
  async queueFirstHireRefunds(now = new Date()): Promise<number> {
    const policy = await this.pricingService.current();
    const cutoff = new Date(now.getTime() - policy.firstHireRefundDays * 24 * 60 * 60 * 1000);
    const paid = await this.prisma.payment.findMany({
      // A ₹499 recorded as paid outside the app keeps the rule it had before it was recorded as a
      // payment (no automatic refund; FirstHireService.status shows no refund date for it).
      where: { type: 'first_hire_fee', status: { in: ['succeeded', 'completed'] }, confirmedAt: { lte: cutoff }, businessId: { not: null }, OR: [{ confirmedBy: null }, { confirmedBy: { not: 'recorded_outside' } }] },
      select: { id: true, code: true, amount: true, confirmedAt: true, businessId: true, city: true },
    });
    let raised = 0;
    for (const payment of paid) {
      const businessId = payment.businessId!;
      const [selections, turnDowns, existing] = await Promise.all([
        this.prisma.placement.count({ where: { businessId, status: { not: 'cancelled' } } }),
        this.prisma.interview.count({ where: { businessId, result: 'not_selected', resultRecordedAt: { gte: payment.confirmedAt ?? undefined } } }),
        this.prisma.payment.findFirst({ where: { type: 'refund', subjectType: 'business', subjectId: businessId, refundKind: 'first_hire_unfilled' }, select: { id: true } }),
      ]);
      if (existing) continue;
      if (!firstHireRefundDue({ paidAt: payment.confirmedAt, now, refundDays: policy.firstHireRefundDays, turnDownLimit: policy.firstHireRefundTurnDowns, turnDowns, anySelection: selections > 0 })) continue;
      const refund = await this.prisma.payment.create({
        data: {
          code: await this.idService.generateCode('payment'),
          city: payment.city,
          type: 'refund',
          amount: payment.amount,
          status: 'pending',
          subjectType: 'business',
          subjectId: businessId,
          businessId,
          refundKind: 'first_hire_unfilled',
          approvalNote: `₹499 first hire: no one selected within ${policy.firstHireRefundDays} days of ${payment.code}`,
        },
      });
      const business = await this.prisma.business.findUnique({ where: { id: businessId }, select: { code: true } });
      // The daily job raised it: the System's, never the CEO's (CEO check 5 Dec 2026).
      const actorId = SYSTEM_ACTOR_ID;
      {
        await this.auditService.log({
          action: 'business.first_hire_refund_due', entityType: 'Business', entityCode: business?.code ?? businessId, actorId, city: payment.city,
          after: { refundCode: refund.code, amountPaise: refund.amount, firstHirePaymentCode: payment.code, turnDowns },
        });
      }
      raised += 1;
    }
    return raised;
  }

  async queueJoiningRewards(now = new Date()): Promise<number> {
    const policy = await this.pricingService.current();
    const rewardDays = policy.joiningRewardAfterDays;
    const rewardAmount = policy.joiningRewardPaise;
    // 1 Dec 2026 (owner): no joining reward for job seekers any more; Settings keeps it at ₹0.
    if (!Number.isSafeInteger(rewardAmount) || rewardAmount <= 0) return 0;

    const placements = await this.prisma.placement.findMany({
      where: {
        status: 'active',
        joinedDate: { not: null },
      },
      include: {
        replacementClaims: {
          where: { decision: 'accepted' },
        },
      },
    });

    let queuedCount = 0;

    for (const placement of placements) {
      if (!placement.joinedDate) continue;

      const daysElapsed = Math.floor(
        (now.getTime() - placement.joinedDate.getTime()) / (24 * 60 * 60 * 1000),
      );
      if (daysElapsed < rewardDays) {
        continue;
      }

      // Worker is still there: no accepted replacement claim on this placement
      if (placement.replacementClaims && placement.replacementClaims.length > 0) {
        continue;
      }

      // Once per placement: check if joining_reward already exists
      const existing = await this.prisma.payment.findFirst({
        where: { placementId: placement.id, type: 'joining_reward' },
      });
      if (existing) {
        continue;
      }

      const payment = await this.createJoiningReward(placement, rewardAmount);
      if (!payment) continue;

      await this.auditService.log({
        action: 'joining_reward_queued',
        entityType: 'payment',
        entityCode: payment.code,
        actorId: placement.createdByStaffId ?? placement.jobSeekerId,
        city: placement.city,
        after: {
          code: payment.code,
          placementId: placement.id,
          jobSeekerId: placement.jobSeekerId,
          amount: rewardAmount,
          status: 'pending',
        },
      });

      queuedCount++;
    }

    return queuedCount;
  }

  /**
   * Queues the ₹200 joining reward for one placement, once. H2: two runs of the job
   * at once (or a manual run during the nightly one) still queue one reward: the lock
   * makes the second wait and look again, and the partial unique index on placementId
   * refuses a second reward in any case. Null when the placement already has one.
   */
  async createJoiningReward(
    placement: { id: string; city: string; jobSeekerId: string },
    rewardAmountPaise: number,
  ) {
    const existingWhere = { placementId: placement.id, type: 'joining_reward' };
    const code = await this.idService.generateCode('payment');
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockSubject(tx, `joining_reward:${placement.id}`);
        if (await tx.payment.findFirst({ where: existingWhere })) return null;
        return tx.payment.create({
          data: {
            code,
            city: placement.city,
            type: 'joining_reward',
            amount: rewardAmountPaise,
            status: 'pending',
            subjectType: 'job_seeker',
            subjectId: placement.jobSeekerId,
            jobSeekerId: placement.jobSeekerId,
            placementId: placement.id,
          },
        });
      });
    } catch (error) {
      if (isDuplicatePayout(error)) return null;
      throw error;
    }
  }

  async triggerReferralPayout(placementId: string, actorId?: string) {
    return this.paymentService.createReferralPayout(placementId, actorId);
  }

  /**
   * Staff whose calls a person may pick as the claim's owner call — the same
   * people GET /calls shows them: everyone's for the CEO and Managers, their
   * team's for a Team Lead, their own for agents.
   */
  async claimCallStaffIds(actor: { id: string; role: string }): Promise<string[] | null> {
    if (actor.role === 'ceo' || actor.role === 'manager') return null;
    if (actor.role === 'team_lead') {
      // The shared own-team definition (OwnTeam), the Team Lead included.
      return new OwnTeam(this.prisma).memberIds(actor.id);
    }
    return [actor.id];
  }

  /** Call agents and Team Leads report only on placements they may see (GET /placements scope); outside it → 404. */
  async assertClaimScope(actor: { id: string; role: string }, placement: { id: string; code: string }): Promise<void> {
    if (actor.role !== 'call_agent' && actor.role !== 'team_lead') return;
    const scope = await this.placementListScope(actor);
    const visible = await this.prisma.placement.findFirst({ where: { AND: [scope, { id: placement.id }] }, select: { id: true } });
    if (!visible) throw new NotFoundException(`Placement '${placement.code}' not found`);
  }

  async reportClaim(
    placementIdOrCode: string,
    dto: ReportClaimDto,
    actorId: string,
    now = new Date(),
  ) {
    if (!actorId) throw new BadRequestException('actorId is required');

    const actor = await this.prisma.staff.findUnique({ where: { id: actorId } });
    if (!actor) throw new NotFoundException(`Staff '${actorId}' not found`);

    const allowedRoles = ['field_agent', 'call_agent', 'team_lead', 'manager', 'ceo'];
    if (!allowedRoles.includes(actor.role)) {
      throw new ForbiddenException(`Role '${actor.role}' cannot report replacement claims`);
    }

    const placement = await this.prisma.placement.findFirst({
      where: {
        OR: [{ id: placementIdOrCode }, { code: placementIdOrCode }],
      },
      include: {
        business: true,
        jobSeeker: true,
        vacancy: true,
        payments: true,
      },
    });

    if (!placement) {
      throw new NotFoundException(`Placement '${placementIdOrCode}' not found`);
    }

    if (actor.role === 'field_agent' && placement.business.accountAgentId !== actor.id) {
      throw new ForbiddenException('Field agents may only report claims for their account businesses');
    }
    await this.assertClaimScope(actor, placement);

    // D2 (rev 176): a selected, paid candidate who never joined (confirmed, no joining recorded) is
    // reported with "never_joined" on or after the joining day; the replacement does not count.
    const neverJoined = dto.reason === 'never_joined' && placement.status === 'confirmed' && !placement.joinedDate && Boolean(placement.joiningDate);
    if (placement.status !== 'active' && !neverJoined) {
      throw new BadRequestException(
        `Cannot report claim on placement in status '${placement.status}'; placement must be active`,
      );
    }

    const rootPlacement = placement.rootPlacementId
      ? await this.prisma.placement.findUnique({
          where: { id: placement.rootPlacementId },
          include: { payments: true },
        })
      : placement;

    // The 60 days run from the first employee's joining day: the root's, or — when the root never
    // joined and was swapped (D2) — the first joining recorded in the chain.
    const guaranteeStart = rootPlacement
      ? rootPlacement.joinedDate ?? (await this.firstJoinedInChain(rootPlacement.id))
      : null;
    if (!rootPlacement || (!guaranteeStart && !neverJoined)) {
      throw new BadRequestException(
        'Placement has no recorded joinedDate; cannot evaluate replacement claim',
      );
    }
    // 1 Dec 2026 (owner): the ₹499 first hire has no replacement; the business can add the
    // guarantee (15%) while the worker is still in the job.
    if (rootPlacement.firstHirePlan === 'starter') {
      throw new BadRequestException(FIRST_HIRE_NO_GUARANTEE_MESSAGE);
    }

    // Indian calendar days: the guarantee counts from the first worker's joining
    // day; a replacement worker cannot leave before his own joining day.
    const leftDay = istDayOf(dto.workerLeftOn ?? '');
    if (!dto.workerLeftOn || !leftDay) {
      throw new BadRequestException('Invalid workerLeftOn date');
    }
    const workerLeftOn = new Date(dto.workerLeftOn);
    const policy = await this.pricingService.current();
    const windowDays = policy.replacementWindowDays;
    const rootJoinedDay = guaranteeStart ? istDayOf(guaranteeStart)! : null;
    const ownJoinedDay = istDayOf(placement.joinedDate ?? (neverJoined ? placement.joiningDate! : guaranteeStart!))!;
    const today = istDayOf(now)!;

    if (leftDay < ownJoinedDay) {
      throw new BadRequestException(
        neverJoined
          ? `A candidate who never joined is reported on or after the joining day (${ownJoinedDay})`
          : `workerLeftOn cannot be earlier than the joining day (${ownJoinedDay}); employee cannot leave before they started`,
      );
    }

    if (rootJoinedDay && leftDay > addDays(rootJoinedDay, windowDays)) {
      throw new BadRequestException(
        `Worker left outside the ${windowDays}-day replacement guarantee window`,
      );
    }

    if (leftDay > today) {
      throw new BadRequestException('workerLeftOn cannot be in the future');
    }

    if (!dto.callRecordId) {
      throw new BadRequestException('callRecordId is required');
    }

    const ownerCall = await this.prisma.callRecord.findUnique({
      where: { id: dto.callRecordId },
    });

    if (
      !ownerCall ||
      !ownerCall.answered ||
      ownerCall.subjectType !== 'business' ||
      ownerCall.subjectId !== placement.businessId
    ) {
      throw new BadRequestException(
        'Claim must be recorded on an answered call with the owner',
      );
    }

    // The call is the evidence: made on or after the day the worker left (not
    // an older call), not in the future, by someone whose calls this person
    // may use, and not already the evidence of another claim.
    const callAt = ownerCall.createdAt ?? ownerCall.startedAt;
    if (!callAt || callAt.getTime() < istDayStart(leftDay).getTime() || callAt.getTime() > now.getTime()) {
      throw new BadRequestException('The owner call must be made on or after the day the worker left');
    }
    const callStaff = await this.claimCallStaffIds(actor);
    if (callStaff && (!ownerCall.staffId || !callStaff.includes(ownerCall.staffId))) {
      throw new ForbiddenException('Pick a call made by you or your team');
    }
    const usedBy = await this.prisma.replacementClaim.findFirst({ where: { callRecordId: ownerCall.id }, select: { code: true } });
    if (usedBy) {
      throw new ConflictException(`This call is already the evidence of claim ${usedBy.code}`);
    }

    if (!isValidClaimReason(dto.reason)) {
      throw new BadRequestException(`Invalid claim reason '${dto.reason}'`);
    }

    // After a rejection: once more for a fixable mistake (within the original
    // 7 days), never after a late / unpaid / not-covered rejection, and only by
    // a Manager or the CEO after a person reviewed and rejected it.
    const pastClaims = (await this.prisma.replacementClaim.findMany({
      where: { placementId: placement.id, decision: { not: null } },
      select: { code: true, workerLeftOn: true, reportedAt: true, decision: true, decisionReason: true, rejectionCode: true, decidedByStaffId: true, overruledByStaffId: true },
    })) ?? [];
    const refile = refileRule(pastClaims, actor.role, today, policy.claimReportDays);
    if (!refile.allowed) {
      throw new ForbiddenException(refile.message ?? 'This claim cannot be reported again');
    }

    const reportedAt = now;
    const diffDays = daysBetween(leftDay, today);
    const reportedWithinDeadline = diffDays <= policy.claimReportDays;

    const rootFeePayment = rootPlacement.payments?.find(
      (p) => p.type === 'placement_fee' && p.status === 'succeeded',
    );
    const feePaidInFull = rootPlacement.paidAt !== null || !!rootFeePayment;

    const inRejectList = isRejectClaimReason(dto.reason);

    let decision: string | null = null;
    let decisionReason: string | null = null;
    let decidedAt: Date | null = null;
    let rejectionCode: string | null = null;

    if (!reportedWithinDeadline) {
      decision = 'rejected';
      decisionReason = `Auto-rejected: Reported ${diffDays} days after worker left; deadline is ${policy.claimReportDays} days`;
      decidedAt = reportedAt;
      rejectionCode = 'reported_late';
    } else if (!feePaidInFull) {
      decision = 'rejected';
      decisionReason = 'Auto-rejected: Root placement fee is not paid in full';
      decidedAt = reportedAt;
      rejectionCode = 'fee_unpaid';
    } else if (inRejectList) {
      decision = 'rejected';
      decisionReason = `Auto-rejected: Reason '${dto.reason}' is in the non-eligible rejection list`;
      decidedAt = reportedAt;
      rejectionCode = 'reason_not_covered';
    }

    const decisionDueHours = policy.claimDecisionHours;
    const decisionDueAt = new Date(
      reportedAt.getTime() + decisionDueHours * 60 * 60 * 1000,
    );

    const code = await this.idService.generateCode('replacement_claim');

    // One claim waiting per placement: the placement row is locked while we
    // look and create, and a partial unique index (migration
    // 20261129000000_claims_and_set_aside) refuses a second undecided claim even so.
    const openClaimExists = () => new ConflictException('A claim on this placement is already waiting for a decision');
    let claim;
    try {
      claim = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Placement" WHERE "id" = ${placement.id} FOR UPDATE`);
        const waiting = await tx.replacementClaim.findFirst({ where: { placementId: placement.id, decision: null }, select: { id: true } });
        if (waiting) throw openClaimExists();
        return tx.replacementClaim.create({
          data: {
            code,
            placementId: placement.id,
            workerLeftOn,
            reportedAt,
            reportedWithinDeadline,
            feePaidInFull,
            reason: dto.reason,
            evidencePaths: dto.evidencePaths ?? [],
            exitCallRecordId: dto.exitCallRecordId ?? null,
            callRecordId: dto.callRecordId,
            reportedByStaffId: actor.id,
            decision,
            decisionReason,
            rejectionCode,
            decidedByStaffId: null,
            decidedAt,
            decisionDueAt,
            // M10 (rev 178): reported while the business is suspended — its 15-day clock starts paused.
            searchPausedAt: placement.business && isBusinessSuspended(placement.business, reportedAt) ? reportedAt : null,
          },
          include: {
            placement: true,
            callRecord: true,
            exitCallRecord: true,
            decidedByStaff: true,
            overruledByStaff: true,
          },
        });
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        // The other unique index: the same owner call used by a claim made at the same moment.
        const target = JSON.stringify((error as { meta?: unknown }).meta ?? '');
        if (/call/i.test(target)) throw new ConflictException('This call is already the evidence of another claim');
        throw openClaimExists();
      }
      throw error;
    }

    await this.auditService.log({
      action: 'replacement_claim_reported',
      entityType: 'ReplacementClaim',
      entityCode: claim.code,
      actorId: actor.id,
      city: placement.city,
      after: {
        code: claim.code,
        placementId: placement.id,
        reason: claim.reason,
        decision: claim.decision,
        decisionReason: claim.decisionReason,
        decisionDueAt: claim.decisionDueAt,
      },
    });

    if (!decision && !dto.exitCallRecordId && this.prisma.followUpTask) {
      const taskCode = await this.idService.generateCode('follow_up_task');
      await this.prisma.followUpTask.create({
        data: {
          code: taskCode,
          kind: 'exit_call',
          subjectType: 'job_seeker',
          subjectId: placement.jobSeekerId,
          relatedType: 'replacement_claim',
          relatedId: claim.id,
          dueAt: decisionDueAt,
          assignedStaffId: placement.business.accountAgentId ?? actor.id,
          status: 'pending',
        },
      });
    }

    return claim;
  }

  /** The first joining day recorded among a root placement's chain (the root itself never joined). */
  /**
   * D2: when the first selected candidate never joined, the 60 days count from the
   * first worker in the chain who did join (a never-joined swap takes his place).
   */
  async firstJoinedInChain(rootId: string): Promise<Date | null> {
    const first = await this.prisma.placement.findFirst({
      where: { rootPlacementId: rootId, joinedDate: { not: null } },
      orderBy: { joinedDate: 'asc' },
      select: { joinedDate: true },
    });
    return first?.joinedDate ?? null;
  }

  async decideClaim(
    placementIdOrCode: string,
    claimIdOrCode: string,
    dto: DecideClaimDto,
    actorId: string,
    now = new Date(),
  ) {
    if (!actorId) throw new BadRequestException('actorId is required');

    const actor = await this.prisma.staff.findUnique({ where: { id: actorId } });
    if (!actor) throw new NotFoundException(`Staff '${actorId}' not found`);

    if (!['team_lead', 'manager', 'ceo'].includes(actor.role)) {
      throw new ForbiddenException(
        `Role '${actor.role}' cannot decide replacement claims; requires team_lead, manager or ceo`,
      );
    }

    const claim = await this.prisma.replacementClaim.findFirst({
      where: {
        OR: [{ id: claimIdOrCode }, { code: claimIdOrCode }],
      },
      include: {
        placement: {
          include: {
            business: true,
            jobSeeker: true,
            vacancy: true,
          },
        },
      },
    });

    if (!claim) {
      throw new NotFoundException(`ReplacementClaim '${claimIdOrCode}' not found`);
    }

    if (claim.placementId !== placementIdOrCode && claim.placement.code !== placementIdOrCode) {
      throw new BadRequestException('Claim does not belong to the specified placement');
    }

    if (actor.role === 'team_lead') {
      // businessOwners (rev 170): the account agent's team, else the lead
      // creator's team; with neither, a Manager decides. Same check as the
      // route's own (RbacGuard, placement).
      const business = claim.placement.business;
      if (!(await new OwnTeam(this.prisma).ownsBusiness(actor.id, business))) {
        throw new ForbiddenException('Team Leads can only decide claims for their own team');
      }
    }

    if (claim.reportedByStaffId && claim.reportedByStaffId === actor.id) {
      throw new ForbiddenException('You reported this claim, so someone else decides it');
    }

    const isOverrule = claim.decision !== null;
    if (isOverrule && actor.role !== 'manager' && actor.role !== 'ceo') {
      throw new ForbiddenException('Only Manager or CEO can overrule an existing claim decision');
    }

    if (!['accepted', 'rejected'].includes(dto.decision)) {
      throw new BadRequestException(`Decision must be 'accepted' or 'rejected'; got '${dto.decision}'`);
    }

    if (!dto.decisionReason || dto.decisionReason.trim().length === 0) {
      throw new BadRequestException('decisionReason is required');
    }
    if (dto.rejectionCode !== undefined && dto.rejectionCode !== null && dto.decision === 'rejected' && !isReviewRejectionCode(dto.rejectionCode)) {
      throw new BadRequestException("rejectionCode is one of 'wrong_details', 'no_owner_call' or 'reviewed'");
    }

    const before = {
      decision: claim.decision,
      decisionReason: claim.decisionReason,
      decidedByStaffId: claim.decidedByStaffId,
      decidedAt: claim.decidedAt,
      overruledByStaffId: claim.overruledByStaffId,
      overruleReason: claim.overruleReason,
      placementStatus: claim.placement.status,
    };

    // An automatic rejection (late, fee unpaid, not covered) that is overruled
    // but stays rejected keeps its automatic code: it is never reported again.
    // (Overruling it to accepted stays allowed: owner decision 14 Nov.)
    const currentCode = rejectionCodeOf(claim);
    const keepsAutoCode = dto.decision === 'rejected' && currentCode !== null && isAutoRejectionCode(currentCode);
    const rejectionCode =
      dto.decision !== 'rejected' ? null : keepsAutoCode ? currentCode : isReviewRejectionCode(dto.rejectionCode) ? dto.rejectionCode : 'reviewed';

    const updatedClaim = await this.prisma.$transaction(async (tx) => {
      const updateData: Prisma.ReplacementClaimUncheckedUpdateManyInput = {
        decision: dto.decision,
        decisionReason: dto.decisionReason,
        decidedAt: now,
        rejectionCode,
      };

      if (isOverrule) {
        updateData.overruledByStaffId = actor.id;
        updateData.overruleReason = dto.decisionReason;
      } else {
        updateData.decidedByStaffId = actor.id;
      }

      // Only if nobody decided or overruled it since we read it: an accept and a
      // reject at the same moment never both apply (409 for the second).
      const claimed = await tx.replacementClaim.updateMany({
        where: { id: claim.id, decision: claim.decision, overruledByStaffId: claim.overruledByStaffId },
        data: updateData,
      });
      if (claimed.count !== 1) {
        throw new ConflictException('This claim was decided by someone else meanwhile; reload');
      }
      const updated = await tx.replacementClaim.findUniqueOrThrow({
        where: { id: claim.id },
        include: {
          placement: true,
          decidedByStaff: true,
          overruledByStaff: true,
        },
      });

      if (dto.decision === 'accepted') {
        const policy = await this.getPolicy();
        const rootId = claim.placement.rootPlacementId ?? claim.placementId;
        const rootPlacement = claim.placement.rootPlacementId
          ? await tx.placement.findUniqueOrThrow({ where: { id: rootId } })
          : claim.placement;
        // D2: a candidate who never joined is replaced without using a free replacement.
        const neverJoined = claim.reason === 'never_joined' && claim.placement.status === 'confirmed' && !claim.placement.joinedDate;
        const lastReplacement = !neverJoined && claim.placement.replacementNumber >= policy.maxFreeReplacements;

        // Only an active placement can be accepted: two acceptances (or an
        // accept after the worker was already replaced) never create a second
        // replacement vacancy.
        const moved = await tx.placement.updateMany({
          where: { id: claim.placementId, status: neverJoined ? 'confirmed' : 'active' },
          data: lastReplacement
            ? { status: 'guarantee_ended', guaranteeEndedReason: 'second_replacement_left', dropoutReportedAt: claim.reportedAt }
            : { status: 'dropped_out', dropoutReportedAt: claim.reportedAt },
        });
        if (moved.count !== 1) {
          throw new ConflictException('This placement is no longer active; the claim cannot be accepted');
        }

        if (lastReplacement) {
          if (claim.placementId !== rootId) {
            await tx.placement.update({
              where: { id: rootId },
              data: {
                status: 'guarantee_ended',
                guaranteeEndedReason: 'second_replacement_left',
              },
            });
          }
          await recordStatusChange(tx, {
            subjectType: 'placement',
            subjectId: rootId,
            fromStatus: rootPlacement.status,
            toStatus: 'guarantee_ended',
            changedByStaffId: actor.id,
            reason: 'second_replacement_left',
          });
        } else {
          await recordStatusChange(tx, {
            subjectType: 'placement',
            subjectId: claim.placementId,
            fromStatus: claim.placement.status,
            toStatus: 'dropped_out',
            changedByStaffId: actor.id,
          });

          const origVacancy =
            claim.placement.vacancy ??
            (await tx.vacancy.findUniqueOrThrow({
              where: { id: claim.placement.vacancyId },
            }));
          const replacementVacancyCode = await this.idService.generateCode('vacancy');
          await tx.vacancy.create({
            data: {
              code: replacementVacancyCode,
              city: origVacancy.city,
              businessId: origVacancy.businessId,
              capturedByStaffId: origVacancy.capturedByStaffId,
              replacementForPlacementId: claim.placementId,
              tradeSkill: origVacancy.tradeSkill,
              roleTitle: origVacancy.roleTitle,
              salaryMinPaise: origVacancy.salaryMinPaise,
              salaryMaxPaise: origVacancy.salaryMaxPaise,
              salaryPeriod: origVacancy.salaryPeriod,
              // Same salary, same wage check answer (B7, 5 Dec): the owner's tick carries over too.
              belowLegalMinimum: origVacancy.belowLegalMinimum,
              legalMinimumPaise: origVacancy.legalMinimumPaise,
              ownerToldMinimumWage: origVacancy.ownerToldMinimumWage,
              headcount: 1,
              description: origVacancy.description,
              locality: origVacancy.locality,
              latitude: origVacancy.latitude,
              longitude: origVacancy.longitude,
              shift: origVacancy.shift,
              weeklyOff: origVacancy.weeklyOff,
              workingHours: origVacancy.workingHours,
              extras: origVacancy.extras ?? [],
              experienceRequiredYears: origVacancy.experienceRequiredYears,
              educationRequired: origVacancy.educationRequired,
              languagesRequired: origVacancy.languagesRequired ?? [],
              licencesRequired: origVacancy.licencesRequired ?? [],
              ageMin: origVacancy.ageMin,
              ageMax: origVacancy.ageMax,
              genderRequirement: origVacancy.genderRequirement,
              genderReason: origVacancy.genderReason,
              startDate: origVacancy.startDate,
              urgency: origVacancy.urgency,
              probationDays: origVacancy.probationDays,
              interviewType: origVacancy.interviewType,
              interviewContactName: origVacancy.interviewContactName,
              capturedChannel: origVacancy.capturedChannel,
              status: 'open',
            },
          });
        }
      } else if (
        dto.decision === 'rejected' &&
        isOverrule &&
        claim.decision === 'accepted' &&
        claim.placement.status === 'dropped_out' &&
        claim.placement.dropoutReportedAt?.getTime() === claim.reportedAt.getTime()
      ) {
        // Overruling an acceptance puts the placement back only when this
        // claim is the one that dropped it out.
        const back = await tx.placement.updateMany({
          where: { id: claim.placementId, status: 'dropped_out', dropoutReportedAt: claim.reportedAt },
          data: { status: 'active', dropoutReportedAt: null },
        });
        if (back.count === 1) await recordStatusChange(tx, {
          subjectType: 'placement',
          subjectId: claim.placementId,
          fromStatus: 'dropped_out',
          toStatus: 'active',
          changedByStaffId: actor.id,
        });
      }

      return updated;
    });

    await this.auditService.log({
      action: isOverrule ? 'replacement_claim_overruled' : 'replacement_claim_decided',
      entityType: 'ReplacementClaim',
      entityCode: updatedClaim.code,
      actorId: actor.id,
      city: claim.placement.city,
      before,
      after: {
        decision: updatedClaim.decision,
        decisionReason: updatedClaim.decisionReason,
        decidedByStaffId: updatedClaim.decidedByStaffId,
        overruledByStaffId: updatedClaim.overruledByStaffId,
        overruleReason: updatedClaim.overruleReason,
      },
    });

    return updatedClaim;
  }

  /** A placement's claims. Agents and Team Leads see only placements in their GET /placements scope (404 outside). */
  async listClaims(placementIdOrCode: string, actor?: { id: string; role: string }) {
    const placement = await this.prisma.placement.findFirst({
      where: { OR: [{ id: placementIdOrCode }, { code: placementIdOrCode }] },
    });
    if (!placement) throw new NotFoundException(`Placement '${placementIdOrCode}' not found`);
    if (actor && ['call_agent', 'field_agent', 'team_lead'].includes(actor.role)) {
      const scope = await this.placementListScope(actor);
      const visible = await this.prisma.placement.findFirst({ where: { AND: [scope, { id: placement.id }] }, select: { id: true } });
      if (!visible) throw new NotFoundException(`Placement '${placementIdOrCode}' not found`);
    }

    return this.prisma.replacementClaim.findMany({
      where: { placementId: placement.id },
      include: {
        callRecord: true,
        exitCallRecord: true,
        decidedByStaff: { select: { id: true, code: true, name: true, role: true } },
        overruledByStaff: { select: { id: true, code: true, name: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async checkOverdueClaims(now = new Date()): Promise<number> {
    const overdueClaims = await this.prisma.replacementClaim.findMany({
      where: {
        decision: null,
        decisionDueAt: { lte: now },
      },
      include: {
        placement: true,
      },
    });

    let raisedCount = 0;
    const manager = await this.prisma.staff.findFirst({
      where: { role: 'manager', status: 'active' },
    });

    for (const claim of overdueClaims) {
      const existing = await this.prisma.reviewFlag.findFirst({
        where: {
          kind: 'claim_decision_overdue',
          subjectType: 'replacement_claim',
          subjectId: claim.id,
          status: 'open',
        },
      });

      if (!existing) {
        await this.reviewFlags.raise({
          kind: 'claim_decision_overdue',
          subjectType: 'replacement_claim',
          subjectId: claim.id,
          raisedForStaffId: manager?.id ?? null,
          details: {
            claimCode: claim.code,
            placementId: claim.placementId,
            decisionDueAt: claim.decisionDueAt.toISOString(),
          },
        });
        raisedCount++;
      }
    }

    return raisedCount;
  }

  async getPlacementDaysElapsed(placementId: string, asOf?: Date): Promise<number> {
    const placement = await this.prisma.placement.findFirst({
      where: {
        OR: [{ id: placementId }, { code: placementId }],
      },
    });
    if (!placement) {
      throw new NotFoundException(`Placement '${placementId}' not found`);
    }
    const claim = await this.prisma.replacementClaim.findFirst({
      where: {
        placementId: placement.id,
        decision: 'accepted',
      },
      orderBy: { decidedAt: 'desc' },
    });
    // The 15-day replacement clock starts at the dropout report, not the claim decision.
    const startDate = claim?.reportedAt ?? placement.dropoutReportedAt ?? claim?.decidedAt;
    if (!startDate) {
      return 0;
    }
    const effectiveNow = asOf ?? new Date();
    const diffMs = Math.max(0, effectiveNow.getTime() - startDate.getTime());
    return Math.floor(diffMs / (1000 * 60 * 60 * 24));
  }

  async findAll(actorId: string) {
    const actor = await this.prisma.staff.findUnique({
      where: { id: actorId },
    });
    if (!actor) {
      throw new NotFoundException(`Staff '${actorId}' not found`);
    }

    const where = await this.placementListScope(actor);

    const placements = await this.prisma.placement.findMany({
      where,
      include: {
        business: true,
        jobSeeker: true,
        vacancy: true,
        joiningWorkerCall: true,
        joiningBusinessCall: true,
        replacementClaims: {
          include: {
            callRecord: true,
            exitCallRecord: true,
            decidedByStaff: { select: { id: true, code: true, name: true, role: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        replacementCandidates: {
          include: {
            jobSeeker: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!Array.isArray(placements)) {
      return placements;
    }

    const rootIds = Array.from(new Set(placements.map(p => p.rootPlacementId).filter((id): id is string => Boolean(id))));
    const rootPlacements = rootIds.length > 0 && typeof this.prisma.placement?.findMany === 'function'
      ? await this.prisma.placement.findMany({
          where: { id: { in: rootIds } },
          select: { id: true, code: true, joinedDate: true, guaranteeEndedReason: true, status: true },
        })
      : [];
    const rootMap = new Map(rootPlacements.map(r => [r.id, r]));

    const policy = await this.getPolicy();
    const guaranteeDays = policy.replacementWindowDays;

    return placements.map(p => {
      const root = p.rootPlacementId ? (rootMap.get(p.rootPlacementId) ?? p) : p;
      const rootJoinedDate = root?.joinedDate ?? p.joinedDate ?? null;
      let guaranteeDaysLeft: number | null = null;
      if (rootJoinedDate) {
        const elapsed = Math.floor((Date.now() - new Date(rootJoinedDate).getTime()) / (1000 * 60 * 60 * 24));
        guaranteeDaysLeft = Math.max(0, guaranteeDays - elapsed);
      }
      const claims = p.replacementClaims || [];
      const openClaim = claims.find((c: { decision: string | null }) => c.decision === null) || null;
      const candidates = p.replacementCandidates || [];
      const rejectionsUsed = candidates.filter((rc: { status: string }) => rc.status === 'rejected').length;
      const row = {
        ...p,
        rootJoinedDate,
        guaranteeDaysLeft,
        openClaim,
        rejectionsUsed,
      };
      return PLACEMENT_MONEY_ROLES.has(actor.role) ? row : stripMoney(row);
    });
  }

  /**
   * Whose placements a person lists (GET /placements). The CEO, Managers and Finance:
   * all. A call or field agent: the placements they are involved in, as the account
   * agent of the business, the agent who registered the candidate or introduced him
   * for that vacancy, who proposed the interview, or who created the placement. A Team
   * Lead: the same for anyone on their team (and themselves).
   */
  /** What a person may see of placements (GET /placements; also the "Report worker left" finder). */
  async placementListScope(actor: { id: string; role: string }): Promise<Prisma.PlacementWhereInput> {
    let staffIds: string[];
    if (actor.role === 'call_agent' || actor.role === 'field_agent') {
      staffIds = [actor.id];
    } else if (actor.role === 'team_lead') {
      staffIds = await new OwnTeam(this.prisma).memberIds(actor.id);
    } else if (actor.role === 'manager') {
      // His reporting tree's placements and those with no owner yet (AGENTS.md §7, rev 182).
      return (await managerRecordWheres(this.prisma, actor.id)).placement;
    } else {
      return {};
    }
    const introductions = await this.prisma.candidateIntroduction.findMany({
      where: { shownByStaffId: { in: staffIds } },
      select: { vacancyId: true, jobSeekerId: true },
      distinct: ['vacancyId', 'jobSeekerId'],
      take: 5000,
    });
    return {
      OR: [
        { createdByStaffId: { in: staffIds } },
        { business: businessesOwnedBy(staffIds) },
        { jobSeeker: { registeredByStaffId: { in: staffIds } } },
        { interview: { proposedByStaffId: { in: staffIds } } },
        ...introductions.map((i) => ({ vacancyId: i.vacancyId, jobSeekerId: i.jobSeekerId })),
      ],
    };
  }

  /**
   * M2 (Master Guide rev 178): a replacement whose salary-difference request
   * (D3) is not paid within Settings' upgradePaymentCancelDays (7 by default)
   * of the selection is cancelled by the daily job; a Manager or the CEO can
   * cancel it at once ("Cancel now", with a reason). Cancelling closes the
   * payment request, reopens the replacement vacancy, frees the job seeker,
   * takes the candidate off "accepted" and never counts as a free replacement
   * (countsAsReplacement false), so the claim's replacement search — and its
   * 15-day refund check — carry on as if he had not been selected.
   */
  async cancelUnpaidUpgrades(now = new Date()): Promise<number> {
    const policy = await this.getPolicy();
    const cutoff = new Date(now.getTime() - policy.upgradePaymentCancelDays * 24 * 60 * 60 * 1000);
    const due = await this.prisma.placement.findMany({
      where: { status: 'awaiting_payment', salaryUpgradeDifferencePaise: { not: null }, rootPlacementId: { not: null }, selectedAt: { lte: cutoff } },
      select: { id: true },
    });
    let cancelled = 0;
    try {
      for (const row of due) {
        // One bad row never stops the others (logged; the next daily run tries it again).
        try {
          if (await this.cancelUpgrade(row.id, null, `Salary difference not paid within ${policy.upgradePaymentCancelDays} days of the selection`, now)) cancelled += 1;
        } catch (error) {
          this.logger.error(`Could not cancel the unpaid replacement ${row.id}: ${(error as Error).message}`);
        }
      }
    } finally {
      // M10: suspensions that ended on their date resume their claims' replacement clocks — always.
      await resumeEndedSuspensions(this.prisma, now);
    }
    return cancelled;
  }

  /** "Cancel now" (Manager / CEO, audited). */
  async cancelUpgradeNow(idOrCode: string, actorId: string, body: { reason?: unknown }, now = new Date()) {
    const actor = await this.prisma.staff.findUnique({ where: { id: actorId }, select: { id: true, role: true } });
    if (!actor) throw new NotFoundException('Staff not found');
    if (actor.role !== 'manager' && actor.role !== 'ceo') throw new ForbiddenException('Only a Manager or the CEO cancels a replacement waiting for its salary difference');
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < 5) throw new BadRequestException('Write the reason (at least 5 characters)');
    // The CEO: any placement. A Manager: only placements of their own tree (the people below them).
    let scope: Prisma.PlacementWhereInput = {};
    if (actor.role === 'manager') {
      const tree = [actor.id, ...((await this.reportingScope?.peopleUnder(actor.id)) ?? [])];
      scope = {
        OR: [
          { createdByStaffId: { in: tree } },
          { business: businessesOwnedBy(tree) },
          { jobSeeker: { registeredByStaffId: { in: tree } } },
          { interview: { proposedByStaffId: { in: tree } } },
        ],
      };
    }
    const placement = await this.prisma.placement.findFirst({ where: { AND: [scope, { OR: [{ id: idOrCode }, { code: idOrCode }] }] }, select: { id: true, status: true, salaryUpgradeDifferencePaise: true } });
    if (!placement) throw new NotFoundException('Placement not found');
    if (placement.status !== 'awaiting_payment' || placement.salaryUpgradeDifferencePaise === null) {
      throw new BadRequestException('Only a replacement waiting for its salary-difference payment can be cancelled here');
    }
    const done = await this.cancelUpgrade(placement.id, actor.id, reason.slice(0, 500), now);
    if (!done) throw new ConflictException('This replacement is no longer waiting for its payment');
    return { cancelled: true, placementId: placement.id };
  }

  private async cancelUpgrade(placementId: string, actorId: string | null, reason: string, now: Date): Promise<boolean> {
    const placement = await this.prisma.placement.findUnique({ where: { id: placementId }, select: UPGRADE_TO_CANCEL_SELECT });
    if (!placement) return false;
    // One path for every close of an unpaid replacement (cancel-upgrade.ts): the search goes on, so the
    // vacancy reopens (and its clock pauses at once if the business is suspended now).
    const done = await this.prisma.$transaction((tx) => cancelUpgradeInTx(tx, placement, { actorId, now, statusReason: 'replacement_upgrade_not_paid', reopenSearch: true }));
    if (!done) return false;
    const auditActorId = actorId ?? SYSTEM_ACTOR_ID;
    await announceUpgradeCancelled(this.upgradeAnnouncer(), placement, { auditActorId, automatic: actorId === null, reason });
    return true;
  }

  private upgradeAnnouncer() {
    return {
      audit: this.auditService as unknown as { log: (entry: Record<string, unknown>) => Promise<unknown> },
      notify: this.customerNotifications
        ? (to: { businessId: string } | { jobSeekerId: string }, kind: string, dedupeKey: string) => this.customerNotifications!.notify(to, kind as never, {}, { dedupeKey })
        : undefined,
      sms: this.messaging
        ? (m: { template: string; subjectType: 'business' | 'job_seeker'; subjectId: string; relatedId: string; variables: Record<string, string> }) =>
            // WhatsApp first, SMS as backup (rev 211).
            this.messaging!.sendPreferWhatsApp({ template: m.template, subjectType: m.subjectType, subjectId: m.subjectId, relatedType: 'placement', relatedId: m.relatedId, variables: m.variables })
        : undefined,
    };
  }

  /**
   * M10: claims whose 15-day replacement clock stands still because the
   * business is suspended for good (Manager / CEO list).
   */
  async suspendedBusinessClaims(now = new Date()) {
    const claims = await this.prisma.replacementClaim.findMany({
      // Only searches still open: no replacement accepted, guarantee not ended.
      where: { searchPausedAt: { not: null }, placement: { guaranteeEndedReason: null, replacementCandidates: { none: { status: 'accepted' } }, business: { suspendedAt: { not: null }, suspendedUntil: null } } },
      select: {
        id: true, code: true, reportedAt: true, decision: true, searchPausedAt: true, searchPausedSeconds: true,
        placement: { select: { id: true, code: true, business: { select: { id: true, code: true, name: true, suspendedAt: true, suspendedUntil: true, suspensionReason: true } } } },
      },
      orderBy: { searchPausedAt: 'asc' },
    });
    return claims.map((c) => ({
      claimId: c.id,
      claimCode: c.code,
      decision: c.decision,
      reportedAt: c.reportedAt,
      pausedSince: c.searchPausedAt,
      pausedDays: Math.floor(claimPausedMs(c, c.placement.business, now) / (24 * 60 * 60 * 1000)),
      placement: { id: c.placement.id, code: c.placement.code },
      business: { id: c.placement.business.id, code: c.placement.business.code, name: c.placement.business.name, suspendedAt: c.placement.business.suspendedAt, reason: c.placement.business.suspensionReason },
    }));
  }

  async listPendingClaims(actorId: string) {
    const actor = await this.prisma.staff.findUnique({
      where: { id: actorId },
    });
    if (!actor) {
      throw new NotFoundException(`Staff '${actorId}' not found`);
    }

    const where: Record<string, unknown> = {
      decision: null,
    };

    if (actor.role === 'team_lead') {
      // The business's team decides (businessOwners: account agent, else lead creator).
      where.placement = { business: businessesOwnedBy(await new OwnTeam(this.prisma).memberIds(actor.id)) };
    }

    return this.prisma.replacementClaim.findMany({
      where,
      include: {
        placement: {
          include: {
            business: true,
            jobSeeker: true,
            vacancy: true,
          },
        },
        callRecord: true,
        exitCallRecord: true,
      },
      orderBy: { decisionDueAt: 'asc' },
    });
  }

  async findById(id: string, actorId: string) {
    const actor = await this.prisma.staff.findUnique({
      where: { id: actorId },
    });
    if (!actor) {
      throw new NotFoundException(`Staff '${actorId}' not found`);
    }

    // The same who-can-see rule as the list: out of scope answers 404, as if it did not exist.
    const scope = await this.placementListScope(actor);
    const placement = await this.prisma.placement.findFirst({
      where: {
        AND: [{ OR: [{ id }, { code: id }] }, scope],
      },
      include: {
        business: true,
        jobSeeker: true,
        vacancy: true,
        joiningWorkerCall: true,
        joiningBusinessCall: true,
        replacementClaims: {
          include: {
            callRecord: true,
            exitCallRecord: true,
            decidedByStaff: { select: { id: true, code: true, name: true, role: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        replacementCandidates: {
          include: {
            jobSeeker: true,
          },
        },
      },
    });
    if (!placement) {
      throw new NotFoundException(`Placement '${id}' not found`);
    }

    // Company money (fee, GST) only for the CEO and Finance; agents use the fee calculator.
    return PLACEMENT_MONEY_ROLES.has(actor.role) ? placement : stripMoney(placement);
  }

  async approveRefund(
    id: string,
    dto: ApprovePlacementRefundDto,
    actorId: string,
  ) {
    const actor = await this.prisma.staff.findUnique({
      where: { id: actorId },
    });
    if (!actor) {
      throw new NotFoundException(`Staff '${actorId}' not found`);
    }

    if (!['ceo', 'finance'].includes(actor.role)) {
      throw new ForbiddenException(
        `Role '${actor.role}' cannot approve placement refunds; requires ceo or finance`,
      );
    }

    const placement = await this.prisma.placement.findFirst({
      where: {
        OR: [{ id }, { code: id }],
      },
      include: {
        business: true,
        jobSeeker: true,
        vacancy: true,
        replacementCandidates: true,
      },
    });
    if (!placement) {
      throw new NotFoundException(`Placement '${id}' not found`);
    }

    const rootId = placement.rootPlacementId ?? placement.id;
    const rootPlacement = placement.rootPlacementId
      ? await this.prisma.placement.findUniqueOrThrow({
          where: { id: rootId },
          include: { replacementCandidates: true },
        })
      : placement;

    // A caller's asOf stands in for the clock only in tests; production uses the server clock.
    const now = decisionTime(dto?.asOf);

    const goodwill = dto?.goodwill === true;
    const note = typeof dto?.reason === 'string' && dto.reason.trim() ? dto.reason.trim() : null;
    if (goodwill && !note) {
      throw new BadRequestException('A refund outside the rules (goodwill) needs a written reason');
    }

    const selectedReplacement = await this.prisma.placement.findFirst({
      where: {
        rootPlacementId: rootId,
        replacementNumber: { gt: 0 },
        // M6: a replacement waiting for its salary-difference payment is selected too (no refund meanwhile).
        status: { in: ['awaiting_payment', 'confirmed', 'active', 'completed'] },
      },
    });
    const hasAcceptedReplacement = Boolean(
      selectedReplacement ||
        placement.replacementCandidates.some((rc) => rc.status === 'accepted') ||
        rootPlacement.replacementCandidates?.some((rc) => rc.status === 'accepted'),
    );

    // A payout the bank refused is retried, never made again, so it still counts.
    const existingRefundWhere = {
      placementId: { in: [placement.id, rootId] },
      type: 'refund',
      status: { in: [...LIVE_PAYOUT_STATUSES] },
    };
    const existingRefund = await this.prisma.payment.findFirst({ where: existingRefundWhere });
    const refundWithCeo =
      existingRefund && existingRefund.status === 'pending' && existingRefund.ceoApprovalReason
        ? existingRefund
        : null;

    if (refundWithCeo && actor.role !== 'ceo') {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: 'refund_with_ceo',
        message: `Refund ${refundWithCeo.code} is already with the CEO for approval.`,
        paymentId: refundWithCeo.id,
        paymentCode: refundWithCeo.code,
      });
    }

    // Once the CEO has turned a refund down, Finance cannot approve one for the same
    // placement on its own; only the CEO decides from then on.
    if (actor.role !== 'ceo' && !refundWithCeo) {
      const rejectedByCeo = await this.prisma.payment.findFirst({
        where: { placementId: { in: [placement.id, rootId] }, type: 'refund', status: 'rejected' },
      });
      if (rejectedByCeo && dto?.sendToCeo !== true) {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          code: 'refund_rejected_by_ceo',
          message: `The CEO rejected refund ${rejectedByCeo.code} for this placement. Only the CEO can approve a refund for it now; send it to the CEO.`,
          paymentId: rejectedByCeo.id,
          paymentCode: rejectedByCeo.code,
        });
      }
    }

    // R4: say so first when this placement's refund was rejected (checked again under the lock below).
    if (!refundWithCeo) {
      assertRejectionOverride(await findRefundRejection(this.prisma, { placementId: rootId }), actor, { overrideRejection: dto?.overrideRejection, reason: note });
    }

    const claim = await this.prisma.replacementClaim.findFirst({
      where: {
        placement: { OR: [{ id: rootId }, { rootPlacementId: rootId }] },
        decision: 'accepted',
      },
      orderBy: { decidedAt: 'desc' },
    });

    // Guide: "No replacement within 15 days of the dropout report" — the clock starts
    // when the dropout was reported, not when the claim was decided.
    const claimAcceptedAt = claim?.decidedAt ?? null;
    const dropoutReportedAt = claim?.reportedAt ?? placement.dropoutReportedAt;

    const policy = await this.getPolicy();
    const outsideRules = refundWithCeo ? refundWithCeo.outsideRules : goodwill;
    let refundAmount: number;
    let daysElapsed = 0;
    // M4 (rev 178): 100% means the first fee and every salary difference paid in the chain.
    const chain = await chainRefundOf(this.prisma, rootId);
    const chainFeePaise = chain.feePaise || rootPlacement.placementFee;
    // Saved on the refund (review M1): the credit notes and FN-Refund read the parts, never a single row's fee.
    const refundParts = (chain.parts.length ? chain.parts : [{ placementId: rootId, kind: 'placement_fee', feePaise: rootPlacement.placementFee, gstPaise: rootPlacement.gstAmount }]) as unknown as Prisma.InputJsonValue;

    if (outsideRules) {
      // A goodwill refund skips the guarantee rules, so check the basics here: the fee
      // was paid, nothing has been refunded already, and the amount is within the fee.
      if (existingRefund && !refundWithCeo) {
        throw new BadRequestException(`A refund has already been issued for placement '${rootPlacement.code}'`);
      }
      if (!rootPlacement.paidAt) {
        throw new BadRequestException(`The placement fee for '${rootPlacement.code}' has not been paid, so nothing can be refunded`);
      }
      refundAmount = refundWithCeo
        ? refundWithCeo.amount
        : dto?.amountPaise ?? chainFeePaise;
      if (!Number.isSafeInteger(refundAmount) || refundAmount <= 0 || refundAmount > chainFeePaise) {
        throw new BadRequestException(
          `amountPaise must be a whole number of paise between 1 and the placement fee (${chainFeePaise})`,
        );
      }
    } else {
      const eligibilityResult = evaluatePlacementRefundEligibility(
        {
          code: rootPlacement.code,
          status: placement.status,
          hasAcceptedReplacement,
          hasSelectedReplacement: Boolean(selectedReplacement),
          claimAcceptedAt,
          dropoutReportedAt,
          placementFee: chainFeePaise,
          hasExistingRefund: Boolean(existingRefund) && !refundWithCeo,
          searchDays: policy.replacementSearchDays,
          guaranteeEndedReason: rootPlacement.guaranteeEndedReason,
          // M10: the clock stands still while the business is suspended.
          ...claimRefundPause(claim, placement.business, now),
        },
        now,
      );

      if (!eligibilityResult.eligible) {
        throw new BadRequestException(eligibilityResult.ineligibleReason!);
      }
      refundAmount = eligibilityResult.amountPaise;
      daysElapsed = eligibilityResult.daysElapsed;
    }

    const limitPaise = policy.financeBusinessRefundLimitPaise;
    const ceoReason = refundWithCeo
      ? null
      : businessRefundNeedsCeo({
          actorRole: actor.role,
          amountPaise: refundAmount,
          limitPaise,
          outsideRules,
          sendToCeo: dto?.sendToCeo === true,
        });

    // H2: a double tap or a retry creates one refund. The lock on the root placement
    // makes a second request wait, then find the first refund and stop; the partial
    // unique index on placementId refuses a second live refund in any case.
    const refundLock = refundLockKey.placement(rootId);
    const refundWhat = `A refund for placement ${rootPlacement.code}`;
    const duplicateRefund = async (error: unknown): Promise<never> => {
      if (isDuplicatePayout(error)) {
        throw alreadyExists(refundWhat, await this.prisma.payment.findFirst({ where: existingRefundWhere }));
      }
      throw error;
    };

    if (ceoReason) {
      const sentCode = await this.idService.generateCode('payment');
      const sent = await this.prisma.$transaction(async (tx) => {
        await lockSubject(tx, refundLock);
        const again = await tx.payment.findFirst({ where: existingRefundWhere });
        if (again) throw alreadyExists(refundWhat, again);
        assertRejectionOverride(await findRefundRejection(tx, { placementId: rootId }), actor, { overrideRejection: dto?.overrideRejection, reason: note });
        const p = await tx.payment.create({
          data: {
            code: sentCode,
            city: placement.city,
            type: 'refund',
            amount: refundAmount,
            status: 'pending',
            gatewayReference: null,
            subjectType: 'placement',
            subjectId: placement.id,
            placementId: placement.id,
            businessId: placement.businessId,
            ceoApprovalReason: ceoReason,
            sentToCeoByStaffId: actor.id,
            sentToCeoAt: now,
            outsideRules,
            approvalNote: note,
            refundParts,
          },
        });
        await recordStatusChange(tx, {
          subjectType: 'payment',
          subjectId: p.id,
          fromStatus: null,
          toStatus: 'pending',
          changedByStaffId: actor.id,
          reason: `refund_sent_to_ceo_${ceoReason}`,
        });
        return p;
      }).catch(duplicateRefund);

      await this.auditService.log({
        action: 'refund_sent_to_ceo',
        entityType: 'Placement',
        entityCode: rootPlacement.code,
        actorId: actor.id,
        city: placement.city,
        after: {
          paymentId: sent.id,
          paymentCode: sent.code,
          amount: sent.amount,
          ceoApprovalReason: ceoReason,
          financeLimitPaise: limitPaise,
          outsideRules,
          sentToCeoByStaffId: actor.id,
        },
        reason: note ?? undefined,
      });

      const message = ceoApprovalMessage(ceoReason, refundAmount, limitPaise, sent.code);
      if (ceoReason === 'sent_by_finance') {
        return { ...sent, message };
      }
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: 'refund_sent_to_ceo',
        message,
        ceoApprovalReason: ceoReason,
        paymentId: sent.id,
        paymentCode: sent.code,
      });
    }

    const paymentCode = refundWithCeo ? refundWithCeo.code : await this.idService.generateCode('payment');
    const payment = await this.prisma.$transaction(async (tx) => {
      let p;
      if (!refundWithCeo) {
        await lockSubject(tx, refundLock);
        const again = await tx.payment.findFirst({ where: existingRefundWhere });
        if (again) throw alreadyExists(refundWhat, again);
        // R4: a refund rejected for this placement is raised again only by the CEO, overriding with a reason.
        assertRejectionOverride(await findRefundRejection(tx, { placementId: rootId }), actor, { overrideRejection: dto?.overrideRejection, reason: note });
      }
      if (refundWithCeo) {
        const claimed = await tx.payment.updateMany({
          where: { id: refundWithCeo.id, status: 'pending' },
          data: { status: 'approved', approvedByStaffId: actor.id, approvedAt: now },
        });
        if (claimed.count !== 1) {
          throw new BadRequestException(`Refund ${refundWithCeo.code} has already been decided`);
        }
        p = await tx.payment.findUniqueOrThrow({ where: { id: refundWithCeo.id } });
      } else {
        p = await tx.payment.create({
          data: {
            code: paymentCode,
            city: placement.city,
            type: 'refund',
            amount: refundAmount,
            status: 'approved',
            approvedByStaffId: actor.id,
            approvedAt: now,
            gatewayReference: null,
            subjectType: 'placement',
            subjectId: placement.id,
            placementId: placement.id,
            businessId: placement.businessId,
            outsideRules,
            approvalNote: note,
            refundParts,
          },
        });
      }

      await recordStatusChange(tx, {
        subjectType: 'payment',
        subjectId: p.id,
        fromStatus: refundWithCeo ? 'pending' : null,
        toStatus: 'approved',
        changedByStaffId: actor.id,
        reason: outsideRules ? 'goodwill_refund_approved_by_ceo' : 'placement_guarantee_refund',
      });

      // A refund under the guarantee rules ends the guarantee. A goodwill refund is a
      // CEO decision outside the rules and leaves the placement as it is.
      if (!outsideRules) {
        await tx.placement.update({
          where: { id: rootId },
          data: {
            status: 'guarantee_ended',
            guaranteeEndedReason: 'refunded',
          },
        });

        if (placement.id !== rootId) {
          await tx.placement.update({
            where: { id: placement.id },
            data: {
              status: 'guarantee_ended',
              guaranteeEndedReason: 'refunded',
            },
          });
        }

        await recordStatusChange(tx, {
          subjectType: 'placement',
          subjectId: rootId,
          fromStatus: rootPlacement.status,
          toStatus: 'guarantee_ended',
          changedByStaffId: actor.id,
          reason: 'refunded',
        });
      }

      return p;
    }).catch(duplicateRefund);

    await this.auditService.log({
      action: 'refund_approved',
      entityType: 'Placement',
      entityCode: rootPlacement.code,
      actorId: actor.id,
      city: placement.city,
      before: {
        status: placement.status,
        guaranteeEndedReason: rootPlacement.guaranteeEndedReason,
      },
      after: {
        paymentId: payment.id,
        paymentCode: payment.code,
        amount: payment.amount,
        type: 'refund',
        reason: note ?? '60-day replacement guarantee cash refund',
        daysElapsed,
        guaranteeEndedReason: outsideRules ? rootPlacement.guaranteeEndedReason : 'refunded',
        approvedByStaffId: actor.id,
        approvedByRole: actor.role,
        financeLimitPaise: limitPaise,
        outsideRules,
        ceoApprovalReason: refundWithCeo?.ceoApprovalReason ?? null,
        sentToCeoByStaffId: refundWithCeo?.sentToCeoByStaffId ?? null,
      },
    });

    // Phase 18 Task 4: When a refund becomes owed and the receiver has no account, send link
    if (this.paymentService?.sendPayoutDetailsLinkIfNoAccount) {
      await this.paymentService.sendPayoutDetailsLinkIfNoAccount(
        'business',
        placement.businessId,
        actor.id,
        actor.role,
        now,
      );
    }

    return payment;
  }

  async getInvoice(id: string, actorId: string): Promise<GstInvoiceResponse> {
    const actor = await this.prisma.staff.findUnique({
      where: { id: actorId },
    });
    if (!actor) {
      throw new NotFoundException(`Staff '${actorId}' not found`);
    }
    return this.buildInvoice(id, actor.id);
  }

  /**
   * The business's own copy, opened from the signed link sent after it paid
   * (invoice-link.ts). Same invoice as staff see; the token was checked by the caller.
   */
  async getInvoiceForBusiness(id: string): Promise<GstInvoiceResponse> {
    const invoice = await this.buildInvoice(id, 'system');
    // INF-1: the copy anyone with the link can open never shows the owner's full number.
    const phone = invoice.customer.contactPhone;
    return phone ? { ...invoice, customer: { ...invoice.customer, contactPhone: maskPhoneLast4(phone) } } : invoice;
  }

  private async buildInvoice(id: string, actorId: string): Promise<GstInvoiceResponse> {
    const placement = await this.prisma.placement.findFirst({
      where: { id },
      include: {
        business: true,
        jobSeeker: true,
        vacancy: true,
        payments: true,
      },
    });

    if (!placement) {
      throw new NotFoundException(`Placement '${id}' not found`);
    }

    const eligibleStatuses = ['confirmed', 'active', 'completed', 'dropped_out', 'replaced'];
    if (!eligibleStatuses.includes(placement.status)) {
      throw new BadRequestException(
        `Invoice can only be generated for confirmed or active placements (current status: ${placement.status})`,
      );
    }

    // Determine sequential invoice number. A ₹499 first hire has no placement invoice: the ₹499 and
    // a guarantee added later are invoiced on their own payments (owner, 4 Dec 2026).
    const toInvoice = placement.invoiceCode ? null : placementInvoiceAmounts(placement, placement.business.firstHireFeePaise);
    if (!placement.invoiceCode && !toInvoice) {
      throw new BadRequestException('This first hire is invoiced on its ₹499 payment (and on its guarantee payment if one was added): see Invoices');
    }
    let invoiceNumber: string = placement.invoiceCode ?? '';
    if (!placement.invoiceCode && toInvoice) {
      invoiceNumber = await this.idService.generateCode('invoice');
      await this.prisma.placement.update({
        where: { id: placement.id },
        data: { invoiceCode: invoiceNumber, invoiceFeePaise: toInvoice.feePaise, invoiceGstPaise: toInvoice.gstPaise },
      });
      placement.invoiceFeePaise = toInvoice.feePaise;
      placement.invoiceGstPaise = toInvoice.gstPaise;

      await this.auditService.log({
        action: 'placement.invoice_generated',
        entityType: 'placement',
        entityCode: placement.code,
        actorId,
        city: placement.city,
        after: {
          invoiceCode: invoiceNumber,
          placementId: placement.id,
        },
      });
    }

    // Re-use stored placement fee and GST from placement record at creation, never today's policy!
    const policy = await this.getPolicy();
    const gstPercent = placement.gstPercentAtCreation ?? policy.gstPercent;
    const feePercent = placement.feePercentAtCreation ?? policy.placementFeePercent;
    // What the invoice printed when it was issued (frozen: adding the guarantee never rewrites it).
    const baseAmountPaise = placement.invoiceFeePaise ?? (placement.placementFee || calculatePlacementFee(placement.agreedSalary, feePercent));
    const totalTaxPaise = placement.invoiceGstPaise ?? (placement.gstAmount || calculateGst(baseAmountPaise, gstPercent));
    const totalAmountPaise = baseAmountPaise + totalTaxPaise;

    const { cgstRatePercent, sgstRatePercent, cgstAmountPaise, sgstAmountPaise } = invoiceGstSplit(totalTaxPaise, gstPercent);

    // Company details come from Settings (entered by the CEO). Environment values are
    // only a fallback, used when the Settings value is empty.
    const supplier: InvoiceSupplier = {
      legalName: policy.companyLegalName?.trim() || process.env.COMPANY_LEGAL_NAME?.trim() || 'Laboura Private Limited',
      gstin: policy.companyGstin?.trim() || process.env.COMPANY_GSTIN || 'GSTIN_PENDING_REGISTRATION',
      address: policy.companyAddress?.trim() || process.env.COMPANY_ADDRESS || 'Bengaluru, Karnataka, India',
      state: 'Karnataka',
      stateCode: '29',
    };

    const customer: InvoiceCustomer = {
      businessId: placement.business.id,
      businessCode: placement.business.code,
      businessName: placement.business.name,
      contactName: placement.business.ownerName || placement.business.additionalContactName || null,
      contactPhone: placement.business.phone,
      gstin: placement.business.gstNumber ?? null,
      address: placement.business.address,
      locality: placement.business.locality,
      city: placement.business.city,
      state: 'Karnataka',
      stateCode: '29',
    };

    const placementInfo: InvoicePlacementInfo = {
      placementId: placement.id,
      placementCode: placement.code,
      candidateCode: placement.jobSeeker.code,
      candidateName: placement.jobSeeker.name,
      // D17 (rev 176): the candidate's phone is never on the business's invoice (masked until the joining day).
      tradeSkill: placement.vacancy.tradeSkill,
      monthlySalaryPaise: placement.agreedSalary,
      joinedDate: placement.joinedDate ? placement.joinedDate.toISOString() : null,
    };

    // The invoice is dated on the day the fee was paid (the bank-confirmed payment),
    // not the joining date.
    const feePayment = (placement.payments ?? [])
      .filter((p) => p.type === 'placement_fee' && ['succeeded', 'completed'].includes(p.status) && p.confirmedAt)
      .sort((a, b) => a.confirmedAt!.getTime() - b.confirmedAt!.getTime())[0];
    const invoiceDate = (feePayment?.confirmedAt ?? placement.paidAt ?? placement.updatedAt ?? new Date()).toISOString();

    return {
      invoiceNumber,
      invoiceDate,
      supplier,
      customer,
      placement: placementInfo,
      lineItems: [
        {
          itemNumber: 1,
          // D3: a replacement hired at a higher salary is invoiced for the fee on the difference only.
          description: placement.salaryUpgradeDifferencePaise
            ? `Replacement salary difference for trade: ${placement.vacancy.tradeSkill} (${feePercent}% of ${formatINR(placement.salaryUpgradeDifferencePaise)} a month more than ${formatINR(placement.replacedSalaryPaise ?? 0)})`
            : placement.firstHirePlan && placement.firstHireCreditPaise > 0
              ? `Placement fee for trade: ${placement.vacancy.tradeSkill} (${feePercent}% of monthly salary, less the first-hire ${formatINR(placement.firstHireCreditPaise)} already invoiced)`
              : `Placement fee for trade: ${placement.vacancy.tradeSkill} (${feePercent}% of monthly salary)`,
          sacCode: '9985',
          baseAmountPaise,
          taxRatePercent: gstPercent,
          cgstRatePercent,
          cgstAmountPaise,
          sgstRatePercent,
          sgstAmountPaise,
          igstRatePercent: 0,
          igstAmountPaise: 0,
          totalAmountPaise,
        },
      ],
      summary: {
        subtotalPaise: baseAmountPaise,
        totalTaxPaise,
        totalAmountPaise,
        currency: 'INR',
        amountInWords: formatINR(totalAmountPaise),
      },
    };
  }

  async exportPlacements(
    query: ExportPlacementsQueryDto,
    actorId: string,
  ): Promise<RegulatoryPlacementExportRow[]> {
    const actor = await this.prisma.staff.findUnique({
      where: { id: actorId },
    });
    if (!actor) {
      throw new NotFoundException(`Staff '${actorId}' not found`);
    }

    const where: Prisma.PlacementWhereInput = {};
    if (actor.role === 'manager') {
      // A Manager exports only his own teams' placements and unowned ones (AGENTS.md §7, rev 182).
      where.AND = [(await managerRecordWheres(this.prisma, actor.id)).placement];
    }

    if (query.status) {
      where.status = queryText(query.status, 'status');
    }

    if (query.locality) {
      where.business = { locality: query.locality };
    }

    // The period is the joining date: a placement not joined yet is in no period (export check 5 Dec, D2).
    const from = exportPeriodDate(query.from ?? query.fromDate, 'from');
    const to = exportPeriodDate(query.to ?? query.toDate, 'to');
    if (from || to) {
      where.joinedDate = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
    }

    const placements = await this.prisma.placement.findMany({
      where,
      include: {
        business: true,
        jobSeeker: true,
        vacancy: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return placements.map((p) => ({
      placementCode: p.code,
      joinedDate: p.joinedDate ? p.joinedDate.toISOString().split('T')[0] : '',
      dropoutDate: p.dropoutReportedAt ? p.dropoutReportedAt.toISOString().split('T')[0] : '',
      tradeSkill: p.vacancy?.tradeSkill ?? '',
      candidateCode: p.jobSeeker.code,
      employerCode: p.business.code,
      employerName: p.business.name,
      monthlySalaryINR: toRupees(p.agreedSalary),
      placementFeeINR: toRupees(p.placementFee),
      status: p.status,
      locality: p.business.locality,
      city: p.city,
    }));
  }
}

/** A period end of the government export: a valid date or 400 (never "Invalid Date", which matched everything). */
export function exportPeriodDate(value: string | undefined, name: string): Date | null {
  if (value === undefined || value === '') return null;
  const text = queryText(value, name);
  const date = text ? new Date(text) : null;
  if (!date || Number.isNaN(date.getTime())) throw new BadRequestException(`'${name}' must be a date`);
  return date;
}

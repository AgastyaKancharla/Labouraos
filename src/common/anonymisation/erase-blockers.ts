import { ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { REFUND_GUARANTEE_WINDOW_DAYS, refundGuaranteeDeadline } from '../money/money';
import { LIVE_VACANCY_STATUSES } from '../../modules/vacancy/live-vacancy-count';
import { REFUND_FORFEITING_HIT_REASONS } from '../../modules/job-seeker/job-seeker-refund-guards';
import { loadStandingWithdrawals, REFUND_ENDING_CONSENT_PURPOSES } from '../../modules/consent/consent-withdrawal-state';
import { PAID_WAITING_ID } from '../../modules/job-seeker/job-seeker.status';

/**
 * ONE check of what stands in the way of deleting (erasing) a job seeker's or a business's profile.
 * Used by the direct erase (POST /job-seekers/:id/erase, /businesses/:id/erase), by the CEO's approval of an
 * "Ask to delete" request, and by the Delete-my-account desk (C-Privacy). It returns every reason, in plain
 * words, so the screen can show them all. Payments and invoices are never touched by an erase; this only
 * decides whether it is safe to erase NOW.
 *
 * Owner rule (26 Dec 2026, default until the lawyer and CA say otherwise): a paid person whose refund guarantee is
 * still running is NOT deleted, because deleting would end the refund.
 */
export type EraseSubject = 'job_seeker' | 'business';

export type EraseBlockerCode =
  | 'money_pending'
  | 'refund_pending'
  | 'refund_owed'
  | 'refund_check_failed'
  | 'guarantee_running'
  | 'live_placement'
  | 'open_interview'
  | 'open_vacancy'
  | 'open_claim'
  | 'bypass_flag';

export interface EraseBlocker {
  code: EraseBlockerCode;
  /** Plain words for the person on the screen. */
  text: string;
  /** The older message the anonymise service has always thrown for this reason (tests and logs know it). */
  legacy?: string;
}

export interface EraseCheck {
  blocked: boolean;
  reasons: EraseBlocker[];
}

/** The two money facts about a job seeker. */
export interface EraseMoneyFlags {
  guaranteeRunning: boolean;
  refundOwed: boolean;
}

export interface EraseCheckOptions {
  /**
   * The Delete-my-account desk works the two money facts out for the whole app account; it passes them in
   * (null: they could not be worked out). Left out, they are worked out for this record.
   */
  flags?: EraseMoneyFlags | null;
  /** The person saw the warning and accepted that deleting ends the refund guarantee (app request only). */
  guaranteeAcknowledged?: boolean;
  /** Injectable clock. */
  now?: Date;
}

/** The slice of the pricing service the check needs. */
export interface GuaranteeDaysSource {
  current(): Promise<{ jobSeekerGuaranteeDays: number }>;
}

const LIVE_PLACEMENT_STATUSES = ['awaiting_payment', 'confirmed', 'active'];
const LIVE_INTERVIEW_STATUSES = ['offered', 'confirmed'];
const MONEY_OPEN_STATUSES = ['pending', 'approved', 'processing'];
const ENDED_JOB_SEEKER_STATUSES = ['placed', 'closed', 'deactivated', 'refunded'];
const REFUND_DONE_STATUSES = ['rejected', 'cancelled', 'reversed'];
const REFUND_PAID_STATUSES = ['succeeded', 'completed'];

/**
 * An open replacement claim, an open bypass flag and unpaid money: the three refusals the anonymise service has
 * always made (it still makes them itself, as its last safety net). Every one that applies is returned.
 */
export async function disputeAndMoneyBlockers(prisma: PrismaService, subject: EraseSubject | 'referral', id: string): Promise<EraseBlocker[]> {
  const out: EraseBlocker[] = [];
  // A referral partner has no placements of its own: only the flag and the money checks apply.
  const placementWhere = subject === 'job_seeker' ? { jobSeekerId: id } : subject === 'business' ? { businessId: id } : null;

  const openClaim = !placementWhere ? null : await prisma.replacementClaim.findFirst({
    where: {
      placement: placementWhere,
      OR: [{ decision: null }, { decision: 'accepted', placement: { status: { in: ['dropped_out', 'active', 'confirmed'] } } }],
    },
  });
  const dropped = openClaim || !placementWhere ? null : await prisma.placement.findFirst({ where: { ...placementWhere, status: 'dropped_out' } });
  if (openClaim || dropped) {
    out.push({
      code: 'open_claim',
      text: 'A replacement claim is still open for this profile. Decide the claim first.',
      legacy: 'Cannot anonymise: subject has an open replacement claim',
    });
  }

  const placements = placementWhere ? await prisma.placement.findMany({ where: placementWhere, select: { id: true } }) : [];
  const placementIds = placements.map((p) => p.id);
  const openFlag = await prisma.reviewFlag.findFirst({
    where: {
      kind: 'bypass_suspected',
      status: 'open',
      OR: [{ subjectType: subject, subjectId: id }, ...(placementIds.length ? [{ subjectType: 'placement', subjectId: { in: placementIds } }] : [])],
    },
  });
  if (openFlag) {
    out.push({
      code: 'bypass_flag',
      text: 'A bypass check is still open for this profile. The Team Lead or CEO must close it first.',
      legacy: 'Cannot anonymise: subject has an open bypass_suspected flag',
    });
  }

  const money = await prisma.payment.findMany({
    where: { OR: [{ jobSeekerId: id }, { businessId: id }, { referralId: id }], status: { in: MONEY_OPEN_STATUSES } },
    select: { type: true },
  });
  const unpaid = money.filter((m) => m.type !== 'refund');
  const refunds = money.filter((m) => m.type === 'refund');
  if (unpaid.length) {
    out.push({
      code: 'money_pending',
      text: 'There is unpaid money still pending or approved for this profile. Finish or cancel the payment first.',
      legacy: 'Cannot anonymise: subject has unpaid money pending or approved',
    });
  }
  if (refunds.length) {
    out.push({
      code: 'refund_pending',
      text: 'A refund for this profile is still being paid. It is paid first, then the profile can be deleted.',
      legacy: 'Cannot anonymise: subject has unpaid money pending or approved',
    });
  }
  return out;
}

/** The refund facts of one job seeker, worked out the way the Laboura app's Home does. */
export async function jobSeekerMoneyFlags(
  prisma: PrismaService,
  pricing: GuaranteeDaysSource | null | undefined,
  id: string,
  now: Date,
): Promise<EraseMoneyFlags> {
  const seeker = await prisma.jobSeeker.findUnique({
    where: { id },
    select: { status: true, paymentReceivedAt: true, guaranteeStartsAt: true },
  });
  if (!seeker?.paymentReceivedAt) return { guaranteeRunning: false, refundOwed: false };
  const days = pricing ? (await pricing.current()).jobSeekerGuaranteeDays : REFUND_GUARANTEE_WINDOW_DAYS;
  const paidAt = seeker.paymentReceivedAt;
  const deadline = seeker.guaranteeStartsAt ? refundGuaranteeDeadline(seeker.guaranteeStartsAt, days) : null;

  // Running: paid, not ended, and either waiting for the ID check (his ₹499 can still come back) or inside the days.
  const ended = ENDED_JOB_SEEKER_STATUSES.includes(seeker.status);
  const guaranteeRunning = ended ? false : !seeker.guaranteeStartsAt ? seeker.status === PAID_WAITING_ID : Boolean(deadline && now.getTime() <= deadline.getTime());

  // Owed: the days ran out, nothing ended the refund, and no refund has been made yet.
  const [hit, standing, refundPayment] = await Promise.all([
    prisma.jobSeekerHit.findFirst({
      where: { jobSeekerId: id, reason: { in: [...REFUND_FORFEITING_HIT_REASONS] }, reversedAt: null, supersededAt: null },
      select: { id: true },
    }),
    loadStandingWithdrawals(prisma, [id], REFUND_ENDING_CONSENT_PURPOSES),
    prisma.payment.findFirst({
      where: { jobSeekerId: id, type: 'refund', createdAt: { gte: paidAt } },
      orderBy: { createdAt: 'desc' },
      select: { status: true },
    }),
  ]);
  const forfeited = ended || Boolean(hit) || standing.has(id);
  let refundOwed = false;
  if (refundPayment && !REFUND_DONE_STATUSES.includes(refundPayment.status)) {
    // Paid already: nothing owed. Not paid yet: it is with Finance (refund_pending says so).
    refundOwed = !REFUND_PAID_STATUSES.includes(refundPayment.status);
  } else if (refundPayment && refundPayment.status === 'rejected') {
    refundOwed = false;
  } else if (forfeited && seeker.status !== 'placed') {
    refundOwed = false;
  } else if (deadline && !forfeited && now.getTime() > deadline.getTime()) {
    refundOwed = true;
  }
  return { guaranteeRunning, refundOwed };
}

/**
 * Every reason this profile cannot be erased now (empty: it can). Reads only; writes nothing.
 * `pricing` is optional: without it the default 30 days are used for the guarantee.
 */
export async function checkEraseBlockers(
  prisma: PrismaService,
  pricing: GuaranteeDaysSource | null | undefined,
  subject: EraseSubject,
  id: string,
  options: EraseCheckOptions = {},
): Promise<EraseCheck> {
  const now = options.now ?? new Date();
  const reasons: EraseBlocker[] = [];

  if (subject === 'job_seeker') {
    const flags = options.flags === undefined ? await jobSeekerMoneyFlags(prisma, pricing, id, now) : options.flags;
    if (!flags) {
      reasons.push({ code: 'refund_check_failed', text: 'We could not check if a refund is owed. Try again.' });
    } else {
      if (flags.refundOwed) {
        reasons.push({ code: 'refund_owed', text: 'A refund is still owed to this person. It is paid first, then the profile can be deleted.' });
      } else if (flags.guaranteeRunning && options.guaranteeAcknowledged !== true) {
        reasons.push({
          code: 'guarantee_running',
          text: options.guaranteeAcknowledged === false
            ? 'The refund guarantee is running and the person has not confirmed that deleting ends it.'
            : 'The 30-day refund guarantee is still running, and deleting would end the refund. Wait until it ends.',
        });
      }
    }
  }

  const holder = subject === 'job_seeker' ? { jobSeekerId: id } : { businessId: id };
  const [placements, interviews, vacancies] = await Promise.all([
    prisma.placement.count({ where: { ...holder, status: { in: LIVE_PLACEMENT_STATUSES } } }),
    prisma.interview.count({ where: { ...holder, status: { in: LIVE_INTERVIEW_STATUSES } } }),
    subject === 'business' ? prisma.vacancy.count({ where: { businessId: id, status: { in: LIVE_VACANCY_STATUSES } } }) : Promise.resolve(0),
  ]);
  if (placements) reasons.push({ code: 'live_placement', text: 'This profile has a live placement. Wait until it ends.' });
  if (interviews) reasons.push({ code: 'open_interview', text: 'An open interview is booked. Cancel it or record its result first.' });
  if (vacancies) reasons.push({ code: 'open_vacancy', text: 'The business has an open vacancy. Close it first.' });

  reasons.push(...(await disputeAndMoneyBlockers(prisma, subject, id)));
  return { blocked: reasons.length > 0, reasons };
}

/** 409 with every reason in `details.reasons`; the message is the reasons in one sentence each. */
export function eraseBlockedError(reasons: EraseBlocker[]): ConflictException {
  return new ConflictException({
    message: `This profile cannot be deleted now. ${reasons.map((r) => r.text).join(' ')}`,
    code: 'ERASE_BLOCKED',
    reasons: reasons.map((r) => ({ code: r.code, text: r.text })),
  });
}

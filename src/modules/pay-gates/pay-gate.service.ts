import { HttpStatus, Injectable } from '@nestjs/common';
import { codedError } from '../../common/http/coded-error';
import { BALANCE_PAYMENT_TYPE } from '../../common/money/two-part-fee';
import { PAY_GATES_SWITCH, PayGatePayment, SeekerPayState, seekerPayState, whyNotBookable, whyNumbersHeld } from '../../common/money/pay-gates';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { firstPaymentPrices } from '../pricing/first-payment-price';

/**
 * Owner, 22 Dec 2026: the pay gates (switch `pay_before_interview`). Read-only: it never changes a record. With the switch off every
 * method says "allowed" and reads nothing, so the old behaviour is exactly as it was. The words and the rules are in common/money/pay-gates.ts.
 */
@Injectable()
export class PayGateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly switches: RuntimeSwitchService,
  ) {}

  on(): Promise<boolean> {
    return this.switches.isOn(PAY_GATES_SWITCH);
  }

  /** The pay state of several job seekers in two queries. */
  async states(jobSeekerIds: readonly string[]): Promise<Map<string, SeekerPayState>> {
    const out = new Map<string, SeekerPayState>();
    const ids = [...new Set(jobSeekerIds)];
    if (!ids.length) return out;
    const [seekers, payments] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, paymentReceivedAt: true } }),
      this.prisma.payment.findMany({
        where: { jobSeekerId: { in: ids }, type: { in: ['activation', 'reactivation', BALANCE_PAYMENT_TYPE, 'refund'] } },
        select: { id: true, jobSeekerId: true, type: true, status: true, amount: true, createdAt: true, refundsPaymentId: true },
      }),
    ]);
    const prices = await firstPaymentPrices(this.prisma);
    const byId = new Map<string, PayGatePayment[]>();
    for (const p of payments) {
      if (!p.jobSeekerId) continue;
      const list = byId.get(p.jobSeekerId) ?? [];
      list.push(p);
      byId.set(p.jobSeekerId, list);
    }
    for (const s of seekers) out.set(s.id, seekerPayState(s, byId.get(s.id) ?? [], prices));
    return out;
  }

  async state(jobSeekerId: string): Promise<SeekerPayState> {
    return (await this.states([jobSeekerId])).get(jobSeekerId) ?? 'unpaid';
  }

  /** Refuses (400, SEEKER_NOT_PAID, plain reason) when the switch is on and any of these job seekers has not paid. Does nothing when off. */
  async assertBookable(jobSeekerIds: readonly string[]): Promise<void> {
    if (!(await this.on())) return;
    const states = await this.states(jobSeekerIds);
    for (const id of jobSeekerIds) {
      const reason = whyNotBookable(states.get(id) ?? 'unpaid');
      if (reason) throw codedError(HttpStatus.BAD_REQUEST, 'SEEKER_NOT_PAID', reason);
    }
  }

  /** May the business details go to this job seeker now? Always true when the switch is off. */
  async detailsMayGo(jobSeekerId: string): Promise<boolean> {
    if (!(await this.on())) return true;
    return (await this.state(jobSeekerId)) === 'full';
  }

  /** Has this business paid its own fee / plan step? The first-hire fee, or the fee of a placement for this job seeker. */
  async businessPaid(businessId: string, jobSeekerId?: string): Promise<boolean> {
    const business = await this.prisma.business.findUnique({ where: { id: businessId }, select: { firstHirePaidAt: true } });
    if (business?.firstHirePaidAt) return true;
    const placement = await this.prisma.placement.findFirst({
      where: { businessId, paidAt: { not: null }, status: { notIn: ['cancelled'] }, ...(jobSeekerId ? { jobSeekerId } : {}) },
      select: { id: true },
    });
    return Boolean(placement);
  }

  /**
   * Is the job seeker's copy of the business details (name, address, contact person) held for this interview? Only for an interview
   * booked while the switch was on: an interview booked earlier is grandfathered (its details go as they always did), so turning
   * the switch on never leaves someone already booked without the address. The cut-off is the last time the switch was changed.
   */
  async detailsHeld(interview: { jobSeekerId: string; createdAt: Date; rescheduledFromId?: string | null }): Promise<boolean> {
    if (!(await this.on())) return false;
    const row = await this.prisma.runtimeSwitch.findUnique({ where: { key: PAY_GATES_SWITCH }, select: { updatedAt: true } });
    // A new time for a booking is still that booking: the first interview of the chain decides.
    let bookedAt = interview.createdAt;
    let from = interview.rescheduledFromId ?? null;
    for (let hops = 0; from && hops < 20; hops += 1) {
      const earlier = await this.prisma.interview.findUnique({ where: { id: from }, select: { createdAt: true, rescheduledFromId: true } });
      if (!earlier) break;
      bookedAt = earlier.createdAt;
      from = earlier.rescheduledFromId;
    }
    if (row && bookedAt.getTime() < row.updatedAt.getTime()) return false;
    return (await this.state(interview.jobSeekerId)) !== 'full';
  }

  /** For a list: why numbers are held for each (job seeker, business) pair, null where they may be shared. Empty map when off. */
  async numbersHeldFor(pairs: ReadonlyArray<{ jobSeekerId: string; businessId: string }>): Promise<Map<string, { seeker: SeekerPayState; reason: string | null }>> {
    const out = new Map<string, { seeker: SeekerPayState; reason: string | null }>();
    if (!pairs.length || !(await this.on())) return out;
    const states = await this.states(pairs.map((p) => p.jobSeekerId));
    const businessIds = [...new Set(pairs.map((p) => p.businessId))];
    const [businesses, placements] = await Promise.all([
      this.prisma.business.findMany({ where: { id: { in: businessIds } }, select: { id: true, firstHirePaidAt: true } }),
      this.prisma.placement.findMany({
        where: { businessId: { in: businessIds }, paidAt: { not: null }, status: { notIn: ['cancelled'] } },
        select: { businessId: true, jobSeekerId: true },
      }),
    ]);
    const firstFeePaid = new Set(businesses.filter((b) => b.firstHirePaidAt).map((b) => b.id));
    const placementPaid = new Set(placements.map((p) => `${p.jobSeekerId}:${p.businessId}`));
    for (const p of pairs) {
      const seeker = states.get(p.jobSeekerId) ?? 'unpaid';
      const businessPaid = firstFeePaid.has(p.businessId) || placementPaid.has(`${p.jobSeekerId}:${p.businessId}`);
      out.set(`${p.jobSeekerId}:${p.businessId}`, { seeker, reason: whyNumbersHeld(seeker, businessPaid) });
    }
    return out;
  }

  /** Why phone numbers may not be exchanged between this job seeker and this business yet, or null when they may. Null when off. */
  async numbersHeldReason(jobSeekerId: string, businessId: string): Promise<string | null> {
    if (!(await this.on())) return null;
    const state = await this.state(jobSeekerId);
    return whyNumbersHeld(state, state === 'full' ? await this.businessPaid(businessId, jobSeekerId) : false);
  }
}

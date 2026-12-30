import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { hideBanned } from '../../common/banned/not-banned';
import { phoneLast4 } from '../../common/phone/indian-mobile';
import { blocksFor } from '../call/contact-block';
import { PricingService } from '../pricing/pricing.service';
import { calculateAge } from '../job-seeker/job-seeker.validator';
import { TwoPartFeeService } from '../payment/two-part-fee.service';
import { FirstHireService } from '../first-hire/first-hire.service';
import { firstHireRequestAmount, GUARANTEE_UPGRADE_PAYMENT_TYPE } from '../first-hire/first-hire.rules';
import { BusinessJourneyService } from '../business-journey/business-journey.service';
import { ConsentClock } from '../consent/consent-clock';
import { RegistrationStepsPolicy } from '../registration-steps/registration-steps.policy';
import { ownNumbers, OwnNumberSubject } from './own-number';
import { BALANCE_PAYMENT_TYPE } from '../../common/money/two-part-fee';
import { FIRST_HIRE_PAYMENT_TYPE } from '../first-hire/first-hire.rules';
import { LinkProgress, messageSentAt, newest, openedOf, paymentLinkFacts, progressOf, publicLinksOf, seenOf } from './link-progress';

/**
 * Owner, 28 Dec 2026: one button per link. This is the single rule for which buttons a job seeker's or a business's record
 * shows, whether each can be sent now, and the numbers it may go to (their own saved numbers only). Every screen reads it.
 */
export interface PayLinkNumber {
  key: string;
  label: string;
  last4: string;
}

export interface PayLinkButton {
  show: boolean;
  canSend: boolean;
  reason: string | null;
  /** Left out for a Manager (AGENTS.md §7: a Manager sees no money). */
  amountPaise?: number;
  toNumbers: PayLinkNumber[];
}

const REQUIRED_CONSENTS = ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'job_updates'];

@Injectable()
export class PayLinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly twoPartFee: TwoPartFeeService,
    private readonly firstHire: FirstHireService,
    private readonly journey: BusinessJourneyService,
    private readonly clock: ConsentClock,
    private readonly steps: RegistrationStepsPolicy,
  ) {}

  async jobSeeker(ref: string, actor: { id: string; role: string }) {
    // A banned person gets no pay links: their record answers 404 here, like every other staff screen.
    const seeker = await this.prisma.jobSeeker.findFirst({
      where: hideBanned({ OR: [{ id: ref }, { code: ref }] }),
      select: { id: true, phone: true, photoStoragePath: true, paymentReceivedAt: true, guaranteeFloorPaise: true, dateOfBirth: true },
    });
    if (!seeker) throw new NotFoundException(`Job seeker '${ref}' not found`);
    const [policy, numbers, blocked, consents, verified, balanceState, openRequest, selfieIdRequired] = await Promise.all([
      this.pricing.current(),
      this.numbers('job_seeker', seeker.id),
      this.blocked('job_seeker', seeker.id),
      this.prisma.consent.findMany({ where: { subjectType: 'job_seeker', subjectId: seeker.id, granted: true, withdrawnAt: null }, select: { purpose: true } }),
      this.prisma.identityVerification.findFirst({ where: { jobSeekerId: seeker.id, status: 'verified', nameMatches: true, isAdult: true }, select: { id: true } }),
      this.twoPartFee.state(seeker.id),
      this.prisma.payment.findFirst({ where: { jobSeekerId: seeker.id, type: 'activation', status: 'pending', expectedAmountPaise: { not: null } }, select: { id: true } }),
      this.steps.requiredForSeeker(seeker.id),
    ]);
    const given = new Set(consents.map((row) => row.purpose));
    const registered = REQUIRED_CONSENTS.every((purpose) => given.has(purpose)) && (!selfieIdRequired || Boolean(seeker.photoStoragePath && verified));
    const paid = Boolean(seeker.paymentReceivedAt);
    const under18 = seeker.dateOfBirth ? calculateAge(seeker.dateOfBirth, this.clock.now()) < policy.adultMinimumAge : false;
    // The same refusals as ConsentLinkService.createPaymentLink.
    const payBlocked = blocked ?? (seeker.guaranteeFloorPaise === null ? 'waiting_for_trade' : under18 ? 'under_18' : null);
    // Someone else pays: never the job seeker's own main number, and only a saved one.
    const payerNumbers = numbers.filter((n) => n.key !== 'main');
    const otherPayerReason = blocked ?? (!openRequest ? 'no_open_request' : payerNumbers.length === 0 ? 'save_number_first' : null);
    const money = (amountPaise: number) => (actor.role === 'manager' ? {} : { amountPaise });
    return {
      consent: button(!registered, blocked, numbers),
      first: { ...button(!paid, payBlocked, numbers), ...money(policy.firstPaymentPaise) },
      full: { ...button(!paid, payBlocked, numbers), ...money(policy.activationFeePaise) },
      balance: { ...button(balanceState.balanceDue, blocked, numbers), ...money(policy.activationFeePaise - policy.firstPaymentPaise) },
      otherPayer: button(!paid, otherPayerReason, payerNumbers),
      progress: await this.jobSeekerProgress(seeker.id, { registered, paid, consented: REQUIRED_CONSENTS.every((purpose) => given.has(purpose)), fullFeePaise: policy.activationFeePaise }),
    };
  }

  private async jobSeekerProgress(id: string, at: { registered: boolean; paid: boolean; consented: boolean; fullFeePaise: number }) {
    const [payments, links, consentSent, firstSent, fullSent] = await Promise.all([
      this.prisma.payment.findMany({
        where: { jobSeekerId: id, type: { in: ['activation', BALANCE_PAYMENT_TYPE] } },
        select: { id: true, code: true, type: true, status: true, expectedAmountPaise: true, amount: true },
      }),
      publicLinksOf(this.prisma, 'registration', 'job_seeker', id),
      messageSentAt(this.prisma, 'job_seeker', id, ['consent_link', 'js_consent_link']),
      messageSentAt(this.prisma, 'job_seeker', id, ['js_pay_first', 'first_payment_link']),
      messageSentAt(this.prisma, 'job_seeker', id, ['js_pay_full']),
    ]);
    const facts = await paymentLinkFacts(this.prisma, payments);
    const activation = payments.filter((p) => p.type === 'activation');
    const isFull = (p: (typeof payments)[number]) => (p.expectedAmountPaise ?? p.amount) >= at.fullFeePaise;
    const linksOf = (kind: 'first' | 'full') => links.filter((l) => {
      const m = l.metadata as { payKind?: string; issuedTo?: string } | null;
      return m?.payKind === kind && m.issuedTo === 'payment_link';
    });
    const now = this.clock.now();
    const first = facts(activation.filter((p) => !isFull(p)));
    const full = facts(activation.filter(isFull));
    const balance = facts(payments.filter((p) => p.type === BALANCE_PAYMENT_TYPE));
    return {
      // Any registration link they opened shows them the consent page first.
      consent: progressOf(now, consentSent, openedOf(links), seenOf(links), at.consented),
      first: progressOf(now, newest([firstSent, first.sentAt]), newest([openedOf(linksOf('first')), first.openedAt]), newest([seenOf(linksOf('first')), first.openedAt]), first.paid, at.registered),
      // Paid with no request row to say which (recorded by hand): the full fee's button carries the tick.
      full: progressOf(now, newest([fullSent, full.sentAt]), newest([openedOf(linksOf('full')), full.openedAt]), newest([seenOf(linksOf('full')), full.openedAt]), full.paid || (at.paid && !first.paid), at.registered),
      balance: progressOf(now, balance.sentAt, balance.openedAt, null, balance.paid),
    };
  }

  async business(ref: string, actor: { id: string; role: string }) {
    const business = await this.prisma.business.findFirst({ where: { OR: [{ id: ref }, { code: ref }] }, select: { id: true } });
    if (!business) throw new NotFoundException(`Business '${ref}' not found`);
    const [numbers, blocked, journey, status, atSelection, notTheirs] = await Promise.all([
      this.numbers('business', business.id),
      this.blocked('business', business.id),
      this.journey.agentView(business.id),
      this.firstHire.status(business.id),
      this.prisma.payment.findMany({
        where: { status: 'pending', type: { in: ['placement_fee', 'replacement_upgrade'] }, placement: { businessId: business.id } },
        orderBy: { createdAt: 'asc' },
        select: { type: true, expectedAmountPaise: true, amount: true, placement: { select: { id: true, code: true, firstHireCreditPaise: true } } },
      }),
      this.firstHire.assertMaySend(business.id, actor).then(() => false, () => true),
    ]);
    const progress = await this.businessProgress(business.id, status.agreementSigned || journey.steps.some((s) => s.key === 'sign' && s.done), Boolean(status.paid));
    const manager = actor.role === 'manager';
    const money = (amountPaise: number) => (manager ? {} : { amountPaise });
    const firstHireDue = status.required && status.upfrontDue && !status.paid && status.agreementSigned;
    const firstHireReason = manager ? 'role' : notTheirs ? 'not_your_business' : blocked;
    const upgrade = status.firstPlacement?.canUpgrade ? status.firstPlacement : null;
    const upgradePlacement = upgrade ? await this.prisma.placement.findUnique({ where: { code: upgrade.code }, select: { id: true, code: true } }) : null;
    // The roles of POST /placements/:id/guarantee-upgrade.
    const mayUpgrade = ['call_agent', 'field_agent', 'team_lead', 'ceo'].includes(actor.role);
    return {
      progress,
      agreement: button(journey.canResend, blocked, numbers),
      firstHire: {
        ...button(firstHireDue, firstHireReason, numbers),
        ...money(firstHireRequestAmount(status.firstHireFeePaise, status.gstPercent).amountPaise),
      },
      atSelection: atSelection.flatMap((payment) => (payment.placement
        ? [{
          placementId: payment.placement.id,
          code: payment.placement.code,
          kind: payment.type === 'replacement_upgrade' ? 'upgrade_diff' as const : payment.placement.firstHireCreditPaise > 0 ? 'balance' as const : 'full' as const,
          ...money(payment.expectedAmountPaise ?? payment.amount),
        }]
        : [])),
      guaranteeUpgrade: upgrade && upgradePlacement
        ? {
          ...button(true, blocked ?? (mayUpgrade ? null : 'role'), numbers),
          placementId: upgradePlacement.id,
          code: upgradePlacement.code,
          paymentType: GUARANTEE_UPGRADE_PAYMENT_TYPE,
          ...(upgrade.upgradeDuePaise === null ? {} : money(upgrade.upgradeDuePaise)),
        }
        : null,
    };
  }

  private async businessProgress(id: string, signed: boolean, firstHirePaid: boolean) {
    const [payments, links, agreementSent] = await Promise.all([
      this.prisma.payment.findMany({
        where: { OR: [{ businessId: id, type: FIRST_HIRE_PAYMENT_TYPE }, { type: { in: ['placement_fee', 'replacement_upgrade', GUARANTEE_UPGRADE_PAYMENT_TYPE] }, placement: { businessId: id } }] },
        orderBy: { createdAt: 'asc' },
        select: { id: true, code: true, type: true, status: true, expectedAmountPaise: true, amount: true, placement: { select: { id: true, code: true } } },
      }),
      publicLinksOf(this.prisma, 'business_agreement', 'business', id),
      messageSentAt(this.prisma, 'business', id, ['agreement_link']),
    ]);
    const facts = await paymentLinkFacts(this.prisma, payments);
    const of = (some: typeof payments, paid = false): LinkProgress => {
      const f = facts(some);
      return progressOf(this.clock.now(), f.sentAt, f.openedAt, null, paid || f.paid);
    };
    const firstHire = payments.filter((p) => p.type === FIRST_HIRE_PAYMENT_TYPE);
    const placements = new Map(payments.flatMap((p) => (p.type !== GUARANTEE_UPGRADE_PAYMENT_TYPE && p.type !== FIRST_HIRE_PAYMENT_TYPE && p.placement ? [[p.placement.id, p.placement.code] as const] : [])));
    const upgrade = payments.filter((p) => p.type === GUARANTEE_UPGRADE_PAYMENT_TYPE);
    return {
      agreement: progressOf(this.clock.now(), agreementSent, openedOf(links), seenOf(links), signed),
      firstHire: of(firstHire, firstHirePaid),
      atSelection: [...placements].map(([placementId, code]) => ({ placementId, code, ...of(payments.filter((p) => p.type !== GUARANTEE_UPGRADE_PAYMENT_TYPE && p.placement?.id === placementId)) })),
      guaranteeUpgrade: of(upgrade),
    };
  }

  private async numbers(subjectType: OwnNumberSubject, subjectId: string): Promise<PayLinkNumber[]> {
    return (await ownNumbers(this.prisma, subjectType, subjectId)).map((n) => ({ key: n.key, label: n.label, last4: phoneLast4(n.phone) }));
  }

  private async blocked(subjectType: OwnNumberSubject, subjectId: string): Promise<string | null> {
    const blocks = await blocksFor(this.prisma, { subjectType, subjectId });
    return blocks.has('do_not_call') ? 'do_not_call' : blocks.has('wrong_number') ? 'wrong_number' : null;
  }
}

function button(show: boolean, reason: string | null, toNumbers: PayLinkNumber[]): PayLinkButton {
  return { show, canSend: show && reason === null, reason: show ? reason : null, toNumbers };
}

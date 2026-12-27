import { isOnboardingOnlyLink } from '../consent/consent-link.service';
import { quickOnboardingOn, savedByStaff } from '../business/quick-onboarding';
import { BadRequestException, HttpStatus, Injectable, NotFoundException, ConflictException, Optional } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { assertLinkMayAskPayment } from '../../common/customer-auth/app-payment';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { SYSTEM_ACTOR_ID } from '../../common/audit/system-actor';
import { codedError } from '../../common/http/coded-error';
import { formatINR } from '../../common/money/money';
import { OtpService } from '../../common/otp/otp.service';
import { testModeFields } from '../../common/otp/otp-test-mode';
import { pageGateAnswerBody, PageGateService, PageRequestContext, TickProof } from '../../common/page-gate/page-gate.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PublicLinkStoreService } from '../../common/public-link-store.service';
import { PublicOtpLimiter } from '../../common/public-otp-limiter.service';
import { BusinessOwnerCheckService } from '../business/business-owner-check.service';
import { ConsentClock } from '../consent/consent-clock';
import { maskAgreementPhone } from '../consent/business-agreement.template';
import { firstHireChoice, refuseFirstHirePlanChangeOnLink } from '../first-hire/first-hire-choice';
import { FirstHireService } from '../first-hire/first-hire.service';
import { LEGAL_DOCUMENT_VERSIONS } from '../legal/legal-documents';
import { PricingService } from '../pricing/pricing.service';
import { VacancyConfirmationService } from '../vacancy/vacancy-confirmation.service';
import { agreementAsksFirstHirePayment, normaliseFirstHirePlan, upfrontFirstHireDue } from '../first-hire/first-hire.rules';
import { isValidJourneyProof, issueJourneyProof } from './journey-proof';
import { journeyPlan, journeyStepLabel, JourneyCurrent, JourneyFacts, JourneyPlan, JourneyStep } from './business-journey.rules';

const last10 = (phone: string | null | undefined) => (phone ?? '').replace(/\D/g, '').slice(-10);

/** At most this many vacancies are confirmed in one press (the same cap as one owner code on a visit). */
const MAX_CONFIRM_AT_ONCE = 10;

export interface JourneyVacancyView {
  id: string;
  code: string;
  /** The confirmation round the owner saw: a vacancy edited since is refused. */
  round: string;
  trade: string;
  roleTitle: string | null;
  headcount: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string;
  shift: string;
  /** YYYY-MM-DD or empty. */
  startDate: string;
  belowLegalMinimum: boolean;
  legalMinimumPaise: number | null;
}

/**
 * One-link business onboarding (owner decision, 16 Dec 2026): the agreement link is the whole journey.
 * This service works out where a business stands (from its records, every time), serves the owner's
 * page its vacancies and ₹499, confirms the vacancies on the owner's proof, and tells agents the step.
 */
@Injectable()
export class BusinessJourneyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ConsentClock,
    private readonly ownerChecks: BusinessOwnerCheckService,
    private readonly pricing: PricingService,
    private readonly audit: AuditService,
    private readonly vacancies: VacancyConfirmationService,
    private readonly firstHire: FirstHireService,
    private readonly publicLinks: PublicLinkStoreService,
    private readonly otp: OtpService,
    private readonly otpLimiter: PublicOtpLimiter,
    @Optional() private readonly pageGate?: PageGateService,
    @Optional() private readonly switches?: RuntimeSwitchService,
  ) {}

  // ---------------------------------------------------------------- where a business stands

  private async awaitingVacancies(businessId: string, ownerPhone: string) {
    const rows = await this.prisma.vacancy.findMany({
      where: { businessId, status: 'awaiting_confirmation' },
      include: { branch: { select: { contactPersonPhone: true } } },
      orderBy: { code: 'asc' },
    });
    // The journey covers the vacancies this owner confirms: those whose contact person is him.
    // A branch's own contact person keeps his own confirmation.
    return rows.filter((v) => last10(v.branch ? v.branch.contactPersonPhone : ownerPhone) === last10(ownerPhone));
  }

  /** The facts the plan is worked out from, and the business row. */
  async facts(businessId: string): Promise<{ facts: JourneyFacts; onboardingOnly: boolean; signed: boolean; business: NonNullable<Awaited<ReturnType<BusinessJourneyService['loadBusiness']>>>; awaiting: Awaited<ReturnType<BusinessJourneyService['awaitingVacancies']>> }> {
    const business = await this.loadBusiness(businessId);
    if (!business) throw new NotFoundException('Business not found');
    const [agreement, owner, awaiting, confirmedSince, latestLink] = await Promise.all([
      this.prisma.businessAgreement.findFirst({ where: { businessId }, orderBy: { signedAt: 'desc' }, select: { version: true } }),
      this.ownerChecks.state(businessId),
      this.awaitingVacancies(businessId, business.phone),
      business.journeyStartedAt
        ? this.prisma.vacancy.count({ where: { businessId, confirmedAt: { gte: business.journeyStartedAt }, confirmationMethod: { in: ['sms_link', 'link_proved'] } } })
        : Promise.resolve(0),
      this.prisma.publicLink.findFirst({ where: { purpose: 'business_agreement', subjectType: 'business', subjectId: businessId }, orderBy: { createdAt: 'desc' }, select: { metadata: true } }),
    ]);
    // Owner, 20 Dec 2026: a link sent from the office is onboarding only — no payment step; the agent sends the
    // payment link separately once the owner has signed. A field agent's link keeps the ₹499 inside.
    const onboardingOnly = isOnboardingOnlyLink(latestLink?.metadata);
    const signed = agreement?.version === LEGAL_DOCUMENT_VERSIONS.business_agreement;
    const idDone = owner.ownerId.result === 'verified' || owner.ownerId.result === 'pending';
    const addressDone = owner.addressProof.result === 'pending' || owner.addressProof.result === 'checked';
    const paid = Boolean(business.firstHirePaidAt);
    // Before signing the ₹499 is already known to come with the current agreement.
    // Owner, 20 Dec 2026: on "15% at selection" nothing is paid now, so the owner's page has no pay step.
    const payRequired = !onboardingOnly && business.firstHirePlan !== 'full_at_selection' && (business.firstHireRequired || (!signed && agreementAsksFirstHirePayment(LEGAL_DOCUMENT_VERSIONS.business_agreement)));
    return {
      business,
      awaiting,
      onboardingOnly,
      signed,
      facts: {
        signed,
        // Owner, 19 Dec 2026: no minimum documents; a business staff saved (on a call or a visit) is never asked for the
        // owner's ID and proofs on its link: the link is sign → pay. Only a customer-app sign-up keeps the step.
        proofsRequired: owner.required && !(quickOnboardingOn() && savedByStaff(business.leadChannel)),
        proofsDone: idDone && addressDone && owner.businessProof.given,
        vacanciesPending: awaiting.length,
        vacanciesConfirmedInJourney: confirmedSince,
        payRequired,
        paid,
        paidInJourney: !onboardingOnly && Boolean(business.journeyStartedAt && business.firstHirePaidAt && business.firstHirePaidAt >= business.journeyStartedAt),
        doneBefore: Boolean(business.journeyDoneAt),
      },
    };
  }

  private loadBusiness(businessId: string) {
    return this.prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true, code: true, name: true, phone: true, city: true, ownerName: true, additionalContactName: true,
        firstHireRequired: true, firstHirePaidAt: true, firstHireFeePaise: true, firstHirePlan: true, journeyStartedAt: true, journeyDoneAt: true,
        leadChannel: true,
      },
    });
  }

  /** The plan; remembers the first time every step is done (the journey is then finished for good). */
  async plan(businessId: string): Promise<{ plan: JourneyPlan; business: Awaited<ReturnType<BusinessJourneyService['facts']>>['business']; awaiting: Awaited<ReturnType<BusinessJourneyService['awaitingVacancies']>>; onboardingOnly: boolean; signed: boolean }> {
    const { facts, business, awaiting, onboardingOnly, signed } = await this.facts(businessId);
    const plan = journeyPlan(facts);
    if (plan.current === 'done' && business.journeyStartedAt && !business.journeyDoneAt) {
      const now = this.clock.now();
      const changed = await this.prisma.business.updateMany({ where: { id: businessId, journeyDoneAt: null }, data: { journeyDoneAt: now } });
      if (changed.count === 1) {
        await this.audit.log({
          actorId: SYSTEM_ACTOR_ID, action: 'business.journey_completed', entityType: 'Business', entityCode: business.code, city: business.city,
          after: { journeyDoneAt: now.toISOString() }, changedFields: ['journeyDoneAt'], reason: 'The owner finished every step of the one link',
        });
      }
    }
    return { plan, business, awaiting, onboardingOnly, signed };
  }

  private async feeText(business: { firstHireFeePaise: number | null }): Promise<string> {
    return formatINR(business.firstHireFeePaise ?? (await this.pricing.current()).firstHireFeePaise);
  }

  /** What an agent sees on the business page: the step the owner is on, and the vacancies the link covers. */
  async agentView(businessId: string) {
    const { plan, business, awaiting, onboardingOnly, signed } = await this.plan(businessId);
    const now = this.clock.now();
    const links = await this.prisma.publicLink.findMany({
      where: { purpose: 'business_agreement', subjectType: 'business', subjectId: businessId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 1,
      select: { createdAt: true, expiresAt: true, openedAt: true, lastSeenAt: true },
    });
    const latest = links[0] ?? null;
    const active = Boolean(business.journeyStartedAt) && plan.current !== 'done';
    const label = journeyStepLabel(plan.current, await this.feeText(business));
    return {
      businessId,
      active,
      done: plan.current === 'done',
      current: plan.current,
      index: plan.index,
      total: plan.total,
      steps: plan.steps,
      /** "Owner is on: Pay ₹499". */
      ownerIsOn: plan.current === 'done' ? 'Owner has finished every step' : `Owner is on: ${label}`,
      stepLabel: label,
      /** Resend the one link while the journey is not finished. */
      canResend: plan.current !== 'done',
      linkState: !latest ? 'not_sent' : latest.expiresAt.getTime() <= now.getTime() ? 'expired' : 'live',
      linkSentAt: latest?.createdAt ?? null,
      /** Owner, 20 Dec 2026: agents see whether the owner opened the link (and when he was last on it). */
      linkOpenedAt: latest ? latest.openedAt ?? latest.lastSeenAt ?? null : null,
      linkLastSeenAt: latest?.lastSeenAt ?? null,
      /** The vacancies the journey covers: no separate confirmation link or ₹499 button for them while it is active. */
      coveredVacancyIds: active ? awaiting.map((v) => v.id) : [],
      /** The separate ₹499 "send payment link" is hidden while a journey with the payment inside is active. */
      hidesFirstHireLink: active && !onboardingOnly,
      /**
       * Owner, 20 Dec 2026: the office's link is onboarding only; the agent sends the payment link by hand once the
       * owner has signed (the first hire ₹499, or the plan the agent picked).
       */
      onboardingOnly,
      /** Owner, 20 Dec 2026: the plan the agent picked; `payAtSelection` = nothing to pay now (the 15% is asked at selection). */
      firstHirePlan: normaliseFirstHirePlan(business.firstHirePlan),
      payAtSelection: business.firstHirePlan === 'full_at_selection',
      paymentLink: {
        separate: onboardingOnly,
        canSend: onboardingOnly && signed && upfrontFirstHireDue(business),
        paid: Boolean(business.firstHirePaidAt),
      },
    };
  }

  // ---------------------------------------------------------------- the owner's page (opened with his link)

  private async linkFor(token: string) {
    let row: Awaited<ReturnType<PublicLinkStoreService['findByTokenAllowingUsed']>>;
    try {
      row = await this.publicLinks.findByTokenAllowingUsed(token, this.clock.now());
    } catch (error) {
      if (error instanceof NotFoundException) throw new BadRequestException('Invalid consent link token');
      throw error;
    }
    if (row.purpose !== 'business_agreement' || !row.phone) throw new BadRequestException('A valid business agreement link is required');
    return { id: row.id, businessId: row.subjectId, phone: row.phone, createdByStaffId: row.createdByStaffId ?? null, onboardingOnly: isOnboardingOnlyLink(row.metadata), metadata: row.metadata };
  }

  private gateLink(link: { id: string; phone: string; businessId: string }) {
    return { id: link.id, phone: link.phone, subjectType: 'business' as const, subjectId: link.businessId };
  }

  /** Whether this request already proves the owner's number (page proof, or a journey proof from this session). */
  private async proofReady(link: { id: string; phone: string; businessId: string }, ctx: PageRequestContext, proofHeader: string | undefined) {
    if (this.pageGate?.on('agreement')) {
      const answer = await this.pageGate.admit(this.gateLink(link), 'agreement', ctx);
      return { mode: 'number_proof' as const, ready: answer.open, pageGate: pageGateAnswerBody(answer) };
    }
    return { mode: 'code' as const, ready: isValidJourneyProof(link.id, proofHeader, this.clock.now()) };
  }

  /** The page's state: the steps, the current one, and whether his number is already proved for this session. */
  async stateForLink(token: string, ctx: PageRequestContext, proofHeader: string | undefined) {
    const link = await this.linkFor(token);
    // NO_CODE_PROOF, page still closed: like GET /consent/:token, only the masked number and what to do next.
    if (this.pageGate?.on('agreement')) {
      const proof = await this.proofReady(link, ctx, proofHeader);
      if (!proof.ready) {
        return {
          pageClosed: true as const,
          businessName: '',
          ownerName: null,
          maskedPhone: maskAgreementPhone(link.phone),
          current: 'sign' as JourneyCurrent,
          index: 0,
          total: 0,
          steps: [] as JourneyStep[],
          signedAt: null,
          signedName: null,
          proof,
        };
      }
    }
    const { plan, business } = await this.plan(link.businessId);
    const [signed, proof] = await Promise.all([
      this.prisma.businessAgreement.findFirst({ where: { businessId: link.businessId }, orderBy: { signedAt: 'desc' }, select: { signedAt: true, signedName: true } }),
      this.proofReady(link, ctx, proofHeader),
    ]);
    return {
      pageClosed: false as const,
      businessName: business.name,
      ownerName: business.additionalContactName?.trim() || business.ownerName?.trim() || null,
      maskedPhone: maskAgreementPhone(link.phone),
      current: plan.current as JourneyCurrent,
      index: plan.index,
      total: plan.total,
      steps: plan.steps,
      signedAt: signed?.signedAt ?? null,
      signedName: signed?.signedName ?? null,
      proof,
    };
  }

  async vacanciesForLink(token: string, ctx: PageRequestContext = {}): Promise<{ vacancies: JourneyVacancyView[] }> {
    const link = await this.linkFor(token);
    // NO_CODE_PROOF: no vacancy details while the page is closed (the code mode shows them like /consent/:token does).
    if (this.pageGate?.on('agreement')) {
      const answer = await this.pageGate.admit(this.gateLink(link), 'agreement', ctx);
      if (!answer.open) throw codedError(HttpStatus.FORBIDDEN, 'PAGE_CLOSED', 'Send "Hi" on WhatsApp from your registered number to open this page.');
    }
    const business = await this.loadBusiness(link.businessId);
    if (!business) throw new NotFoundException('Business not found');
    const rows = await this.awaitingVacancies(link.businessId, business.phone);
    const views: JourneyVacancyView[] = [];
    for (const v of rows) {
      views.push({
        id: v.id,
        code: v.code,
        round: await this.vacancies.currentRound(v.id),
        trade: v.tradeSkill,
        roleTitle: v.roleTitle ?? null,
        headcount: v.headcount,
        salaryMinPaise: v.salaryMinPaise ?? null,
        salaryMaxPaise: v.salaryMaxPaise ?? null,
        salaryPeriod: v.salaryPeriod ?? 'monthly',
        shift: v.shift ?? '',
        startDate: v.startDate ? v.startDate.toISOString().slice(0, 10) : '',
        belowLegalMinimum: v.belowLegalMinimum === true,
        legalMinimumPaise: v.belowLegalMinimum === true ? v.legalMinimumPaise ?? null : null,
      });
    }
    return { vacancies: views };
  }

  /** "Send code" when the owner comes back in a later session (the used link still opens this page). */
  async sendProofCode(token: string, channel?: 'whatsapp' | 'sms') {
    const link = await this.linkFor(token);
    if (this.pageGate?.on('agreement')) throw codedError(HttpStatus.CONFLICT, 'NO_CODE_PROOF', 'This page proves your number by WhatsApp, not by a code.');
    await this.otpLimiter.claimSend(this.publicLinks.hashToken(token), link.phone, this.clock.now());
    const sent = await this.otp.sendPublicPageOtp(link.phone, token, channel);
    return { success: true, requestId: sent.requestId, phone: maskAgreementPhone(link.phone), ...testModeFields(sent) };
  }

  /** The code he typed proves his number for this session: the page keeps the returned proof. */
  async proveWithCode(token: string, otpRequestId: unknown, code: unknown) {
    const link = await this.linkFor(token);
    if (typeof otpRequestId !== 'string' || typeof code !== 'string' || !otpRequestId || !code) throw new BadRequestException('otpRequestId and code are required');
    if (!(await this.otp.verifyOtp(otpRequestId, code))) throw new BadRequestException('Wrong or expired code');
    if (!(await this.otp.consumeVerifiedForPage(otpRequestId, link.phone, token))) {
      throw new BadRequestException('This code was not sent to the number this link was sent to');
    }
    return { journeyProof: issueJourneyProof(link.id, this.clock.now()) };
  }

  /** A proof for a tick: the page's number proof, or this session's journey proof. Refused (403) with neither. */
  private async requireProof(link: { id: string; phone: string; businessId: string }, ctx: PageRequestContext, proofHeader: string | undefined): Promise<TickProof | null> {
    if (this.pageGate?.on('agreement')) return this.pageGate.proofForTick(this.gateLink(link), 'agreement', ctx);
    if (isValidJourneyProof(link.id, proofHeader, this.clock.now())) return null;
    throw codedError(HttpStatus.FORBIDDEN, 'JOURNEY_PROOF_REQUIRED', 'Enter the code we send to your number first.');
  }

  /** The owner confirms the vacancies he saw (and ticks the legal-minimum notice where it applies). */
  async confirmVacancies(
    token: string,
    body: { vacancies?: unknown; acceptBelowMinimum?: unknown },
    ctx: PageRequestContext,
    proofHeader: string | undefined,
  ) {
    const link = await this.linkFor(token);
    const wanted = Array.isArray(body?.vacancies) ? body.vacancies : [];
    const picks = wanted.filter((v): v is { id: string; round: string } => Boolean(v) && typeof v.id === 'string' && typeof v.round === 'string');
    if (!picks.length || picks.length !== wanted.length || picks.length > MAX_CONFIRM_AT_ONCE) {
      throw codedError(HttpStatus.BAD_REQUEST, 'BATCH_INVALID', `Send 1 to ${MAX_CONFIRM_AT_ONCE} vacancies`);
    }
    const business = await this.loadBusiness(link.businessId);
    if (!business) throw new NotFoundException('Business not found');
    // Only a vacancy of this business, waiting for this owner: nothing else can be confirmed with his link.
    const covered = new Map((await this.awaitingVacancies(link.businessId, business.phone)).map((v) => [v.id, v]));
    for (const pick of picks) {
      if (!covered.has(pick.id)) throw codedError(HttpStatus.BAD_REQUEST, 'VACANCY_NOT_WAITING', 'This vacancy is not waiting for your confirmation any more. Open the page again.');
    }
    const accepted = body?.acceptBelowMinimum === true;
    const proof = await this.requireProof(link, ctx, proofHeader);
    const results: Array<{ id: string; code: string; confirmed: boolean; status: string; error?: string }> = [];
    for (const pick of picks) {
      const row = covered.get(pick.id)!;
      try {
        const done = await this.vacancies.confirmFromJourney(pick.id, { round: pick.round, proof, acceptBelowMinimum: accepted, linkId: link.id });
        results.push({ id: row.id, code: row.code, confirmed: true, status: done.status });
      } catch (error: unknown) {
        // A refused vacancy (changed since he saw it, or the minimum-wage tick missing) is said per vacancy; the others go through.
        const message = error instanceof BadRequestException
          ? ((error.getResponse() as { code?: string; message?: string }).code ?? error.message)
          : error instanceof Error ? error.message : 'Not confirmed';
        results.push({ id: row.id, code: row.code, confirmed: false, status: row.status, error: message });
      }
    }
    return { confirmed: results.filter((r) => r.confirmed).length, vacancies: results };
  }

  /** The ₹499 on his page: the same payment request an agent sends, shown here with the pay link and QR. */
  async paymentForLink(token: string) {
    const link = await this.linkFor(token);
    const business = await this.loadBusiness(link.businessId);
    if (!business) throw new NotFoundException('Business not found');
    if (business.firstHirePaidAt) return { paid: true as const };
    // Owner, 20 Dec 2026: an onboarding-only link never asks for money; the agent sends the payment link separately.
    if (link.onboardingOnly) throw new ConflictException('This link is for signing up only. Your Laboura agent will send the payment link separately.');
    // Paying in the app off: a link the app opened makes no request (the agent's links are not affected).
    await assertLinkMayAskPayment(link.metadata, this.switches);
    // Owner, 19 Dec 2026: the agent set the plan (never set = the default ₹499); the page shows it and pays at once.
    const choice = await firstHireChoice(this.prisma, await this.pricing.current(), link.businessId);
    const payment = await this.firstHire.requestPaymentOnJourney(link.businessId, link.id);
    return { paid: false as const, choice, ...payment };
  }

  /** Owner, 19 Dec 2026: the plan is the agent's; the link only answers for the plan already set (any other is refused). */
  async choosePlanForLink(token: string, plan: unknown) {
    const link = await this.linkFor(token);
    const business = await this.loadBusiness(link.businessId);
    if (!business) throw new NotFoundException('Business not found');
    if (business.firstHirePaidAt) throw new ConflictException('The ₹499 is already paid: the plan can no longer change here');
    await refuseFirstHirePlanChangeOnLink(this.prisma, link.businessId, plan);
    return this.paymentForLink(token);
  }
}

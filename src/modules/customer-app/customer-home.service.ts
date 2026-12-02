import { Inject, Injectable } from '@nestjs/common';
import { isHouseholdBusiness } from '../business/business-auto-check.service';
import { REFUND_FORFEITING_HIT_REASONS } from '../job-seeker/job-seeker-refund-guards';
import { isBusinessSuspended } from '../business/business-candidate-access';
import { Optional } from '@nestjs/common';
import { LegalDocumentService } from '../legal/legal-document.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CustomerScopeService, ScopedProfile } from '../../common/customer-auth/customer-scope.service';
import { refundGuaranteeDeadline } from '../../common/money/money';
import { PAID_WAITING_ID } from '../job-seeker/job-seeker.status';
import { ensureShareSlug, shareLinkUrl } from '../referral/referral-share-link';
import { PricingService } from '../pricing/pricing.service';
import { RegistrationJourneyService } from '../job-seeker/registration-journey.service';
import { firstName } from '../customer-account/customer-account.service';
import { loadStandingWithdrawals, REFUND_ENDING_CONSENT_PURPOSES } from '../consent/consent-withdrawal-state';
import { CANDIDATE_PHOTO_LINK_TTL_SECONDS, CANDIDATE_PHOTO_STORAGE, type CandidatePhotoStorage } from '../job-seeker/photo-storage';
import { candidateAge, interviewResultOpensAt } from '../vacancy/interview-result-window';

const DAY_MS = 24 * 60 * 60 * 1000;
/** A recorded interview result stays on the business Home card for 3 days. */
const RECENT_RESULT_MS = 3 * DAY_MS;
/** Hits that end the refund (guide, Hits): declining, not replying, not turning up. */
// S10 (rev 176): the legacy offer_rejected is offer_declined everywhere.
const REFUND_ENDING_HITS = [...REFUND_FORFEITING_HIT_REASONS];
const PAID_STATUSES = ['succeeded', 'completed'];
const DONE_REFUND_STATUSES = ['rejected', 'cancelled', 'reversed'];
/** 3 Dec (item 28): a payout Laboura still has to make. */
const OWED_PAYOUT_STATUSES = ['pending', 'approved', 'processing'];
/** Withdrawing any of these after paying ends the refund (decided 7 Nov). */
const REFUND_ENDING_CONSENTS = REFUND_ENDING_CONSENT_PURPOSES;

/**
 * The three Home screens (docs/customer-app-api.md §7). Read-only, and only
 * about the caller's own profile. What each side may see follows the guide:
 * a job seeker sees no business before an interview is booked; a business
 * sees a candidate only once an interview is booked with him (first name,
 * age, trade, years, languages and photo — 26 Nov) and never a phone number; a partner sees first
 * names and stages of the people they referred, nothing else.
 */
@Injectable()
export class CustomerHomeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly scope: CustomerScopeService,
    private readonly pricing: PricingService,
    private readonly journey: RegistrationJourneyService,
    @Optional() private readonly legal?: LegalDocumentService,
    @Optional() @Inject(CANDIDATE_PHOTO_STORAGE) private readonly candidatePhotos?: CandidatePhotoStorage,
  ) {}

  async home(accountId: string, profileId: string) {
    const profile = await this.scope.profile(accountId, profileId);
    const body =
      profile.kind === 'job_seeker' ? await this.jobSeekerHome(profile) : profile.kind === 'business' ? await this.businessHome(profile) : await this.referralHome(profile);
    return { ...body, payoutDetailsNeeded: await this.payoutDetailsNeeded(profile, 'refund' in body ? (body.refund as { state: string } | null) : null), legal: await this.legalFor(profile) };
  }

  /**
   * Which terms version this profile accepted (rev 176). `needsReconsent`
   * makes the app show the blocking "We've updated our terms" screen first.
   * For a business only the owner signs; a branch manager is never blocked.
   */
  private async legalFor(profile: ScopedProfile) {
    if (!this.legal) return null;
    const subjectType = profile.kind as 'job_seeker' | 'business' | 'referral';
    const subjectId = profile.jobSeekerId ?? profile.referralId ?? profile.businessId;
    if (!subjectId) return null;
    const status = await this.legal.status(subjectType, subjectId);
    const canAccept = subjectType !== 'business' || (profile.role === 'owner' && !profile.branchId);
    return {
      documentKey: status.documentKey,
      currentVersion: status.currentVersion,
      acceptedVersion: status.acceptedVersion,
      needsReconsent: status.needsReconsent && canAccept,
    };
  }

  // ─── Job seeker ───────────────────────────────────────────────────────

  async jobSeekerHome(profile: ScopedProfile) {
    const id = profile.jobSeekerId!;
    const now = this.clock.now();
    const [seeker, policy, journey] = await Promise.all([
      this.prisma.jobSeeker.findUniqueOrThrow({
        where: { id },
        select: { code: true, name: true, status: true, hitCount: true, paymentReceivedAt: true, guaranteeStartsAt: true },
      }),
      this.pricing.current(),
      this.journey.status(id, true),
    ]);
    const status = journey as Exclude<typeof journey, { otpRequired: true }>;
    const paidAt = seeker.paymentReceivedAt;
    // Rev 211: the 30 days run from guaranteeStartsAt (paid AND ID passed); paidAt only marks this ₹499's cycle.
    const startsAt = seeker.guaranteeStartsAt;
    const deadline = startsAt ? refundGuaranteeDeadline(startsAt, policy.jobSeekerGuaranteeDays) : null;

    const [refundEndingHit, withdrawn, refundPayment, interview] = await Promise.all([
      paidAt
        ? this.prisma.jobSeekerHit.findFirst({
            where: { jobSeekerId: id, reason: { in: REFUND_ENDING_HITS }, reversedAt: null, supersededAt: null },
            select: { id: true },
          })
        : null,
      // Only a withdrawal that still stands (not given again later) ends the guarantee (rev 200).
      paidAt ? loadStandingWithdrawals(this.prisma, [id], REFUND_ENDING_CONSENTS).then((standing) => standing.get(id) ?? null) : null,
      paidAt
        ? this.prisma.payment.findFirst({
            where: { jobSeekerId: id, type: 'refund', createdAt: { gte: paidAt } },
            orderBy: { createdAt: 'desc' },
            select: { status: true, paidAt: true, bankUtr: true, gatewayReference: true },
          })
        : null,
      this.prisma.interview.findFirst({
        where: { jobSeekerId: id, status: { in: ['offered', 'confirmed'] }, slotEndsAt: { gte: new Date(now.getTime() - DAY_MS) } },
        orderBy: { slotStartsAt: 'asc' },
        select: {
          id: true, status: true, slotStartsAt: true, replyDueAt: true, businessDetailsSentAt: true, candidateRespondedAt: true,
          business: { select: { name: true, address: true, latitude: true, longitude: true } },
          vacancy: { select: { locality: true } },
        },
      }),
    ]);

    const forfeited = ['placed', 'closed', 'deactivated', 'refunded'].includes(seeker.status) || Boolean(refundEndingHit) || Boolean(withdrawn);
    const guaranteeActive = Boolean(paidAt && deadline && now <= deadline && !forfeited);
    let refund: { state: string; dueOn: string | null; paidAt: Date | null; reference: string | null } = { state: 'none', dueOn: null, paidAt: null, reference: null };
    if (refundPayment && !DONE_REFUND_STATUSES.includes(refundPayment.status)) {
      refund = PAID_STATUSES.includes(refundPayment.status)
        ? { state: 'paid', dueOn: null, paidAt: refundPayment.paidAt, reference: refundPayment.bankUtr ?? refundPayment.gatewayReference ?? null }
        : { state: 'with_finance', dueOn: null, paidAt: null, reference: null };
    } else if (refundPayment && refundPayment.status === 'rejected') {
      refund = { state: 'not_owed', dueOn: null, paidAt: null, reference: null };
    } else if (paidAt && forfeited && seeker.status !== 'placed') {
      refund = { state: 'not_owed', dueOn: null, paidAt: null, reference: null };
    } else if (paidAt && deadline && !forfeited && now > deadline) {
      refund = { state: 'due', dueOn: deadline.toISOString().slice(0, 10), paidAt: null, reference: null };
    }

    // The business is named only once the interview is booked and its details
    // were sent (no-bypass rule); an offer waiting for a reply shows the time only.
    const booked = Boolean(interview?.businessDetailsSentAt);
    const interviewOut = interview
      ? {
          // 3 Dec 2026 (item 38): the app opens "Reply to this offer" for this interview.
          id: interview.id,
          canReply: interview.status === 'offered' && !interview.candidateRespondedAt && interview.replyDueAt.getTime() > now.getTime(),
          state: booked ? 'booked' : 'offered',
          at: interview.slotStartsAt,
          replyBy: interview.status === 'offered' ? interview.replyDueAt : null,
          area: booked ? (interview.vacancy.locality ?? null) : null,
          businessName: booked ? interview.business.name : null,
          address: booked ? interview.business.address : null,
          latitude: booked ? interview.business.latitude : null,
          longitude: booked ? interview.business.longitude : null,
        }
      : null;

    // 3 Dec 2026 (item 38): "Were you selected?" in the app, while his answer is still open.
    const checkRow = await this.prisma.interview.findFirst({
      where: { jobSeekerId: id, candidateCheckAnswer: 'no_answer', slotStartsAt: { lte: now }, slotEndsAt: { gte: new Date(now.getTime() - 3 * DAY_MS) } },
      orderBy: { slotStartsAt: 'desc' },
      select: { id: true, slotStartsAt: true, business: { select: { name: true } } },
    });
    const offerCheck = checkRow ? { interviewId: checkRow.id, at: checkRow.slotStartsAt, businessName: checkRow.business.name } : null;

    const hits = { count: seeker.hitCount, max: 3 };
    let nextAction = 'none';
    if (status.stopped) nextAction = 'none';
    else if (seeker.status === 'deactivated') nextAction = 'pay_again';
    else if (status.currentStep === 'id_check' && status.steps.selfie && status.idCheck.lastResult === 'none') nextAction = 'open_registration_link';
    // Another ID (PAN, DL, voter ID) waits for a Team Lead's check by eye (PR #135, rev 169): nothing to do but wait.
    else if (status.currentStep === 'id_check' && status.idCheck.waitingForTeamLead) nextAction = 'wait_for_id_check';
    else if (status.currentStep !== 'complete') {
      nextAction = status.currentStep === 'payment'
        ? (status.payment.state === 'confirming' ? 'wait_for_payment_confirmation' : 'pay')
        : 'open_registration_link';
    } else if (interviewOut?.state === 'offered') nextAction = 'reply_to_offer';
    else if (interviewOut?.state === 'booked') nextAction = 'go_to_interview';
    else if (guaranteeActive) nextAction = 'wait_for_offer';

    return {
      kind: 'job_seeker',
      profileId: profile.id,
      code: seeker.code,
      firstName: firstName(seeker.name),
      status: seeker.status,
      steps: {
        phone: true,
        profile: true,
        consent: status.steps.consent,
        selfie: status.steps.selfie,
        idCheck: status.steps.idCheck,
        terms: Boolean(status.termsAcceptedAt),
        payment: status.steps.payment,
      },
      currentStep: status.currentStep,
      stopped: status.stopped,
      idCheck: status.idCheck,
      payment: {
        state: status.payment.state,
        amountPaise: status.payment.amountPaise,
        confirmedAt: status.payment.confirmedAt,
      },
      guarantee: {
        active: guaranteeActive,
        day: startsAt && guaranteeActive ? Math.min(policy.jobSeekerGuaranteeDays, Math.floor((now.getTime() - startsAt.getTime()) / DAY_MS) + 1) : null,
        days: policy.jobSeekerGuaranteeDays,
        startedAt: startsAt,
        endsAt: deadline,
        /** Rev 211: paid, waiting for the ID check — the 30 days have not started. */
        paidWaitingForId: seeker.status === PAID_WAITING_ID,
      },
      hits,
      interview: interviewOut,
      refund,
      offerCheck,
      nextAction,
    };
  }

  /**
   * 3 Dec 2026 (deep check item 28): Laboura owes this person money (the ₹499
   * refund, the joining reward, or a business refund) and has nowhere to pay it.
   * The app then shows "Where should we pay you?", which opens the payout page.
   */
  private async payoutDetailsNeeded(profile: ScopedProfile, refund: { state: string } | null): Promise<boolean> {
    let ownerType: 'job_seeker' | 'business';
    let ownerId: string;
    let owed = false;
    if (profile.kind === 'job_seeker' && profile.jobSeekerId) {
      ownerType = 'job_seeker';
      ownerId = profile.jobSeekerId;
      owed = ['due', 'with_finance'].includes(refund?.state ?? '')
        || Boolean(await this.prisma.payment.findFirst({ where: { jobSeekerId: ownerId, type: 'joining_reward', status: { in: OWED_PAYOUT_STATUSES } }, select: { id: true } }));
    } else if (profile.kind === 'business' && profile.businessId && !profile.branchId) {
      ownerType = 'business';
      ownerId = profile.businessId;
      owed = Boolean(await this.prisma.payment.findFirst({ where: { businessId: ownerId, type: { in: ['refund', 'duplicate_refund'] }, status: { in: OWED_PAYOUT_STATUSES } }, select: { id: true } }));
    } else {
      return false;
    }
    if (!owed) return false;
    const onRecord = await this.prisma.payoutAccount.findFirst({ where: { ownerType, ownerId, status: { not: 'superseded' } }, select: { id: true } });
    return !onRecord;
  }

  // ─── Business ─────────────────────────────────────────────────────────

  async businessHome(profile: ScopedProfile) {
    const businessId = profile.businessId!;
    const branchId = profile.branchId;
    const now = this.clock.now();
    const [business, branch, agreement, visit, doneVisit, vacancies, drafts, workersPlaced, interviewRows] = await Promise.all([
      this.prisma.business.findUniqueOrThrow({
        where: { id: businessId },
        select: { code: true, name: true, verificationStatus: true, verifiedAt: true, inPersonOnboardedAt: true, suspendedAt: true, suspendedUntil: true, suspensionReason: true, businessType: true },
      }),
      branchId ? this.prisma.businessBranch.findUnique({ where: { id: branchId }, select: { name: true } }) : null,
      this.prisma.businessAgreement.findFirst({ where: { businessId }, select: { signedAt: true } }),
      this.prisma.visitAssignment.findFirst({
        where: { businessId, purpose: { in: ['business_signup', 'verification'] }, status: { notIn: ['cancelled'] } },
        orderBy: { createdAt: 'desc' },
        select: { status: true, requestedFor: true, assignedStaff: { select: { name: true } } },
      }),
      this.prisma.businessVisit.findFirst({ where: { businessId }, select: { id: true } }),
      this.prisma.vacancy.findMany({
        where: { businessId, ...(branchId ? { branchId } : {}), status: { notIn: ['cancelled'] } },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true, code: true, tradeSkill: true, headcount: true, status: true, belowLegalMinimum: true,
          _count: { select: { placements: true } },
          interviews: { where: { status: { in: ['offered', 'confirmed'] }, slotStartsAt: { gte: now } }, select: { id: true } },
        },
      }),
      this.prisma.customerVacancyDraft.findMany({
        where: { businessId, status: 'draft', ...(branchId ? { branchId } : {}) },
        orderBy: { updatedAt: 'desc' },
        select: { id: true, form: true, updatedAt: true },
      }),
      // Workers it can report on ("a worker left"): fee paid, working now or due to join.
      this.prisma.placement.count({
        where: { businessId, status: { in: ['active', 'confirmed'] }, ...(branchId ? { vacancy: { branchId } } : {}) },
      }),
      // 26 Nov (owner): the interview card on Home — the shortlisted candidate and the time, then the
      // result. Offered (waiting for him to say yes, slot still ahead), confirmed, or recorded in the last 3 days.
      this.prisma.interview.findMany({
        where: {
          businessId,
          ...(branchId ? { vacancy: { branchId } } : {}),
          OR: [
            { status: 'offered', slotStartsAt: { gt: now } },
            // A confirmed interview stays until its result (or the close sweep); old rows the sweep has not
            // reached yet must not push today's and upcoming cards out of the first 20.
            { status: 'confirmed', slotEndsAt: { gte: new Date(now.getTime() - RECENT_RESULT_MS) } },
            { resultRecordedAt: { gte: new Date(now.getTime() - RECENT_RESULT_MS) } },
          ],
        },
        orderBy: { slotStartsAt: 'asc' },
        take: 20,
        select: {
          id: true, status: true, slotStartsAt: true, slotEndsAt: true, result: true, resultReason: true, resultRecordedAt: true,
          vacancy: { select: { code: true, tradeSkill: true } },
          jobSeeker: {
            select: {
              name: true, dateOfBirth: true, photoStoragePath: true,
              trades: { select: { trade: true, yearsExperience: true, isPrimary: true } },
              languages: { where: { speaks: true }, select: { language: true } },
            },
          },
        },
      }),
    ]);
    const verified = business.verificationStatus === 'verified' || Boolean(business.verifiedAt);
    const visitDone = visit?.status === 'done' || Boolean(doneVisit) || Boolean(business.inPersonOnboardedAt);
    const vacancyRows = vacancies.map((v) => ({
      code: v.code,
      trade: v.tradeSkill,
      headcount: v.headcount,
      status: v.status,
      belowLegalMinimum: v.belowLegalMinimum,
      interviewsUpcoming: v.interviews.length,
      placements: v._count.placements,
    }));
    const interviews = await Promise.all(interviewRows.map(async (iv) => {
      const opensAt = interviewResultOpensAt(iv.slotStartsAt, iv.slotEndsAt);
      const recorded = Boolean(iv.resultRecordedAt);
      const state = recorded
        ? 'result_sent'
        : iv.status === 'offered'
          ? 'waiting_for_candidate'
          : now.getTime() >= opensAt.getTime() ? 'result_due' : 'upcoming';
      const primary = iv.jobSeeker.trades.find((tr) => tr.isPrimary) ?? iv.jobSeeker.trades.find((tr) => tr.trade === iv.vacancy.tradeSkill) ?? iv.jobSeeker.trades[0];
      // The photo helps the owner recognise who is coming; once the result is given it is not needed.
      const photoUrl = !recorded && iv.jobSeeker.photoStoragePath && this.candidatePhotos
        ? await this.candidatePhotos.signedUrl(iv.jobSeeker.photoStoragePath, CANDIDATE_PHOTO_LINK_TTL_SECONDS).catch(() => null)
        : null;
      return {
        id: iv.id,
        vacancyCode: iv.vacancy.code,
        trade: iv.vacancy.tradeSkill,
        startsAt: iv.slotStartsAt,
        endsAt: iv.slotEndsAt,
        resultOpensAt: opensAt,
        state,
        result: recorded ? iv.result : null,
        resultReason: recorded ? iv.resultReason : null,
        // Never a surname, phone number or address before the fee (no-bypass rule).
        candidate: {
          firstName: firstName(iv.jobSeeker.name),
          age: iv.jobSeeker.dateOfBirth ? candidateAge(iv.jobSeeker.dateOfBirth, now) : null,
          trade: primary?.trade ?? null,
          yearsExperience: primary?.yearsExperience ?? null,
          languages: iv.jobSeeker.languages.map((l) => l.language),
          photoUrl,
        },
      };
    }));
    // 25 Nov (rev 211, B5): only households wait for a visit; others are checked automatically after signing.
    const needsVisit = isHouseholdBusiness(business.businessType);
    const nextAction = !agreement
      ? (profile.role === 'owner' && !branchId ? 'sign_agreement' : 'wait_for_approval')
      : needsVisit && !visitDone
        ? 'wait_for_visit'
        : !verified
          ? 'wait_for_approval'
          : vacancyRows.length === 0 ? 'add_vacancy' : 'none';
    // 3 Dec 2026 (item 38): fees waiting to be paid (the 15% fee or a replacement's salary
    // difference) — the owner pays from the app ("Pay now" opens the pay page).
    const feeRows = profile.role === 'owner' && !branchId
      ? await this.prisma.placement.findMany({
        where: { businessId, status: 'awaiting_payment' },
        select: {
          id: true, jobSeeker: { select: { name: true } },
          payments: { where: { status: 'pending', type: { in: ['placement_fee', 'replacement_upgrade'] } }, orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, type: true, amount: true, expectedAmountPaise: true } },
        },
        take: 10,
      }).catch(() => [])
      : [];
    type FeeRow = { id: string; jobSeeker: { name: string } | null; payments: Array<{ id: string; type: string; amount: number; expectedAmountPaise: number | null }> };
    const feesDue = ((feeRows ?? []) as FeeRow[])
      .filter((row: FeeRow) => row.payments?.length)
      .map((row: FeeRow) => ({ placementId: row.id, candidateFirstName: firstName(row.jobSeeker?.name), kind: row.payments[0]!.type, amountPaise: row.payments[0]!.expectedAmountPaise ?? row.payments[0]!.amount }));
    // D6 (rev 176): the suspension banner — no new vacancies, candidates or interviews while it lasts.
    const suspended = isBusinessSuspended(business, now);
    return {
      kind: 'business',
      profileId: profile.id,
      code: business.code,
      name: business.name,
      role: profile.role,
      suspension: suspended
        ? { until: business.suspendedUntil, permanent: !business.suspendedUntil, reason: business.suspensionReason }
        : null,
      branch: branch ? { name: branch.name } : null,
      verificationStatus: business.verificationStatus ?? 'lead',
      tracker: {
        phoneVerified: true,
        agreement: Boolean(agreement),
        visitBooked: Boolean(visit) || visitDone,
        visitDone,
        approved: verified,
        verified,
      },
      visit: visit
        ? { state: visit.status === 'done' ? 'done' : visit.assignedStaff ? 'booked' : 'requested', requestedFor: visit.requestedFor, agentFirstName: firstName(visit.assignedStaff?.name) }
        : visitDone ? { state: 'done', requestedFor: null, agentFirstName: null } : null,
      vacancies: vacancyRows,
      interviews,
      feesDue,
      drafts: drafts.map((d) => ({
        id: d.id,
        trade: typeof (d.form as Record<string, unknown> | null)?.tradeSkill === 'string' ? (d.form as Record<string, string>).tradeSkill : null,
        updatedAt: d.updatedAt,
      })),
      counts: {
        interviewsUpcoming: vacancyRows.reduce((sum, v) => sum + v.interviewsUpcoming, 0),
        placements: vacancyRows.reduce((sum, v) => sum + v.placements, 0),
        /** Workers placed whose fee is paid (working now, or due to join): "Report a worker left" shows when above 0. */
        workersPlaced,
      },
      nextAction,
    };
  }

  // ─── Referral partner ─────────────────────────────────────────────────

  async referralHome(profile: ScopedProfile) {
    const referralId = profile.referralId!;
    const now = this.clock.now();
    const yearStart = new Date(Date.UTC(now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1, 3, 1) - 330 * 60_000);
    const [referral, verification, payoutAccount, consent, referred, payouts, policy] = await Promise.all([
      this.prisma.referral.findUniqueOrThrow({
        where: { id: referralId },
        select: { code: true, name: true, pausedAt: true, photoStoragePath: true },
      }),
      this.prisma.referralIdentityVerification.findFirst({ where: { referralId }, orderBy: { createdAt: 'desc' }, select: { status: true } }),
      this.prisma.payoutAccount.findFirst({ where: { ownerType: 'referral', ownerId: referralId }, select: { id: true } }),
      this.prisma.consent.findFirst({ where: { subjectType: 'referral', subjectId: referralId, granted: true, withdrawnAt: null }, select: { id: true } }),
      this.prisma.jobSeeker.findMany({
        where: { referredById: referralId, anonymisedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: {
          name: true, createdAt: true, paymentReceivedAt: true,
          interviews: { where: { status: { in: ['confirmed', 'completed'] } }, select: { slotStartsAt: true }, take: 1 },
          placements: { where: { joinedDate: { not: null } }, select: { joinedDate: true }, take: 1 },
        },
      }),
      this.prisma.payment.findMany({
        where: { referralId, type: 'referral_payout' },
        orderBy: { createdAt: 'desc' },
        select: { amount: true, status: true, createdAt: true, paidAt: true, bankUtr: true, gatewayReference: true },
      }),
      this.pricing.current(),
    ]);
    // The partner's personal share link page (rev 202): /p/ref/<random slug>, never the RF code.
    const link = shareLinkUrl(await ensureShareSlug(this.prisma, referralId));
    const statement = payouts
      .filter((p) => !['rejected', 'cancelled', 'reversed', 'failed'].includes(p.status))
      .map((p) => ({
        amountPaise: p.amount,
        status: PAID_STATUSES.includes(p.status) ? 'paid' : ['approved', 'processing'].includes(p.status) ? 'approved' : 'due',
        date: p.paidAt ?? p.createdAt,
        upiReference: PAID_STATUSES.includes(p.status) ? (p.bankUtr ?? p.gatewayReference ?? null) : null,
      }));
    const sum = (state: string) => statement.filter((s) => s.status === state).reduce((total, s) => total + s.amountPaise, 0);
    const steps = {
      terms: Boolean(consent),
      selfie: Boolean(referral.photoStoragePath),
      idCheck: verification?.status === 'verified',
      upi: Boolean(payoutAccount),
    };
    const nextAction = !steps.terms || !steps.selfie || !steps.idCheck || !steps.upi ? 'open_registration_link' : 'share_link';
    return {
      kind: 'referral',
      profileId: profile.id,
      code: referral.code,
      firstName: firstName(referral.name),
      paused: Boolean(referral.pausedAt),
      steps,
      share: {
        link,
        qrText: link,
        whatsappText: `Looking for a job in Bengaluru? Register with Laboura using my code ${referral.code}: ${link}`,
      },
      // First name and stage only (decided, question 18): never a phone, surname or workplace.
      referred: referred.map((r) => {
        const joined = r.placements[0]?.joinedDate ?? null;
        const interview = r.interviews[0]?.slotStartsAt ?? null;
        const stage = joined ? 'joined' : interview ? 'interview' : r.paymentReceivedAt ? 'paid' : 'registered';
        return { firstName: firstName(r.name), stage, since: joined ?? interview ?? r.paymentReceivedAt ?? r.createdAt };
      }),
      money: {
        /** What one referral who joins earns now (PricingPolicy.referralPayoutPaise, set by the CEO; ₹150 from 28 Nov). */
        rewardPaise: policy.referralPayoutPaise,
        duePaise: sum('due'),
        approvedPaise: sum('approved'),
        paidPaise: sum('paid'),
        yearTotalPaise: statement.filter((s) => s.status === 'paid' && s.date >= yearStart).reduce((t, s) => t + s.amountPaise, 0),
        statement,
      },
      nextAction,
    };
  }
}

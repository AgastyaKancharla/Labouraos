import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CustomerScopeService, type ScopedProfile } from '../../common/customer-auth/customer-scope.service';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { refundGuaranteeDeadline } from '../../common/money/money';
import { PAID_WAITING_ID } from '../job-seeker/job-seeker.status';
import { publicPageLink } from '../../common/public-pages';
import { PublicLinkStoreService } from '../../common/public-link-store.service';
import { LegalCopyService } from '../consent/legal-copy.service';
import { ensurePayPageToken } from '../payment/pay-page-token';
import { ConsentLinkService } from '../consent/consent-link.service';
import { PricingService } from '../pricing/pricing.service';
import { VacancyService } from '../vacancy/vacancy.service';
import { interviewResultOpensAt } from '../vacancy/interview-result-window';
import { VacancyConfirmationService } from '../vacancy/vacancy-confirmation.service';
import { CreateVacancyDto } from '../vacancy/dto/create-vacancy.dto';
import { CustomerSignInService } from '../customer-account/customer-sign-in.service';
import { CustomerHomeService } from './customer-home.service';

type Body = Record<string, unknown>;

const CALLBACK_TOPICS = ['signup', 'payment', 'interview', 'refund', 'payout', 'vacancy', 'other'] as const;
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
/** Fields of the agent's vacancy form a business may write in the app. */
import { BusinessShiftService } from '../business/business-shift.service';
const VACANCY_FIELDS = [
  'tradeSkill', 'headcount', 'salaryMinPaise', 'salaryMaxPaise', 'salaryPeriod', 'roleTitle', 'description', 'extras',
  'workingHours', 'shift', 'weeklyOff', 'experienceRequiredYears', 'educationRequired', 'languagesRequired',
  'licencesRequired', 'ageMin', 'ageMax', 'genderRequirement', 'genderReason', 'startDate', 'urgency', 'probationDays',
  'interviewType', 'walkInDate', 'interviewSlots', 'interviewContactName', 'branchId', 'businessShiftId',
] as const;
const ACTIVE_JOB_SEEKER_STATUSES_ENDED = ['placed', 'closed', 'deactivated', 'refunded'];
/** Open vacancy drafts one account may keep. */
export const MAX_OPEN_DRAFTS = 20;
/** Links issued to the app per profile per hour. */
export const MAX_LINKS_PER_HOUR = 10;

function validation(message: string, extra: Record<string, unknown> = {}): CustomerApiError {
  return new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, message, extra);
}

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h! * 60 + m!;
}

/**
 * Link issuing for the secure browser sheet, vacancy drafts, call-me-back and
 * delete-my-account (docs/customer-app-api.md §6, §8, §10, §11). Every action is
 * on the caller's own profile, found through CustomerScopeService.
 */
/** 3 Dec (item 28): an in-app payout link lives as long as the WhatsApp one (24 hours). */
const PAYOUT_APP_LINK_TTL_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class CustomerRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly scope: CustomerScopeService,
    private readonly consentLinks: ConsentLinkService,
    private readonly pricing: PricingService,
    private readonly vacancies: VacancyService,
    private readonly vacancyConfirmation: VacancyConfirmationService,
    private readonly signIn: CustomerSignInService,
    private readonly audit: AuditService,
    private readonly homes: CustomerHomeService,
    private readonly shifts: BusinessShiftService,
    private readonly publicLinks: PublicLinkStoreService,
    private readonly legalCopies: LegalCopyService,
  ) {}

  /** An account being deleted can only look, cancel the deletion or sign out (security review M4). */
  private async assertNotDeleting(accountId: string): Promise<void> {
    const account = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { status: true } });
    if (account.status === 'deletion_requested') {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.DELETION_PENDING, 'This account is being deleted. Cancel the deletion first.');
    }
  }

  // ─── Links ────────────────────────────────────────────────────────────

  async issueLink(accountId: string, profileId: string, body: Body) {
    await this.assertNotDeleting(accountId);
    const profile = await this.scope.profile(accountId, profileId);
    const subjectId = profile.jobSeekerId ?? profile.referralId ?? profile.businessId!;
    const recent = await this.prisma.publicLink.count({
      where: { subjectId, createdAt: { gt: new Date(this.clock.now().getTime() - 60 * 60 * 1000) }, metadata: { path: ['issuedTo'], equals: `customer:${accountId}` } },
    });
    if (recent >= MAX_LINKS_PER_HOUR) {
      throw new CustomerApiError(HttpStatus.TOO_MANY_REQUESTS, CUSTOMER_ERROR_CODES.LIMIT_REACHED, 'Too many links in an hour. Try again later.');
    }
    const account = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { language: true } });
    const issuedTo = `customer:${accountId}`;
    const purpose = body?.purpose;
    if (purpose === 'registration') {
      if (profile.kind !== 'job_seeker') throw this.kindMismatch('job_seeker');
      const link = await this.consentLinks.createLink(profile.jobSeekerId!, { sms: false, issuedTo, revokeOthers: false });
      return { url: publicPageLink('registration', link.token), purpose, expiresAt: link.expiresAt };
    }
    if (purpose === 'referral_registration') {
      if (profile.kind !== 'referral') throw this.kindMismatch('referral');
      const link = await this.consentLinks.createReferralTermsLink(profile.referralId!, null, account.language, { sms: false, issuedTo, revokeOthers: false });
      return { url: publicPageLink('referralRegistration', link.token), purpose, expiresAt: link.expiresAt };
    }
    if (purpose === 'business_agreement') {
      if (profile.kind !== 'business') throw this.kindMismatch('business');
      this.scope.assertBusinessOwner(profile);
      const link = await this.consentLinks.createAgreementLink(profile.businessId!, null, account.language, { sms: false, issuedTo });
      return { url: publicPageLink('businessAgreement', link.token), purpose, expiresAt: link.expiresAt };
    }
    if (purpose === 'interview_result') {
      if (profile.kind !== 'business') throw this.kindMismatch('business');
      return this.interviewResultLink(profile, body?.interviewId);
    }
    if (purpose === 'payout') return this.payoutLink(profile, issuedTo);
    if (purpose === 'offer_reply' || purpose === 'offer_check') {
      if (profile.kind !== 'job_seeker') throw this.kindMismatch('job_seeker');
      return this.candidateInterviewLink(profile, purpose, body?.interviewId);
    }
    if (purpose === 'pay_fee') {
      if (profile.kind !== 'business') throw this.kindMismatch('business');
      this.scope.assertBusinessOwner(profile);
      return this.payFeeLink(profile, body?.placementId);
    }
    throw validation('purpose must be registration, referral_registration, business_agreement, interview_result, payout, offer_reply, offer_check or pay_fee', { field: 'purpose' });
  }

  /**
   * 3 Dec 2026 (deep check item 38): the job seeker replies to an interview offer, or says
   * whether he was selected, inside the app. The app gets the same page the WhatsApp link
   * opens (P03 / P06), for his own interview, with the same deadline; the code still goes to
   * his number and the answer is recorded by the existing endpoints.
   */
  private async candidateInterviewLink(profile: ScopedProfile, purpose: 'offer_reply' | 'offer_check', interviewId: unknown) {
    if (typeof interviewId !== 'string' || !interviewId) throw validation('interviewId is required', { field: 'interviewId' });
    const interview = await this.prisma.interview.findFirst({
      where: { id: interviewId, jobSeekerId: profile.jobSeekerId! },
      select: { id: true, status: true, replyDueAt: true, candidateRespondedAt: true, candidateCheckAnswer: true, slotStartsAt: true, slotEndsAt: true, jobSeeker: { select: { phone: true } } },
    });
    if (!interview) throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'That interview is not one of yours');
    const now = this.clock.now();
    if (purpose === 'offer_reply') {
      if (interview.status !== 'offered' || interview.candidateRespondedAt || interview.replyDueAt.getTime() <= now.getTime()) {
        throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'This offer is no longer waiting for your reply');
      }
      const token = await this.consentLinks.createInterviewActionToken(interview.id, 'candidate_reply', interview.jobSeeker.phone, interview.replyDueAt);
      return { url: publicPageLink('offerReply', token), purpose, expiresAt: interview.replyDueAt };
    }
    const policy = await this.pricing.current();
    const expiresAt = new Date(interview.slotEndsAt.getTime() + policy.interviewResultCloseHours * 60 * 60 * 1000);
    if (interview.candidateCheckAnswer !== 'no_answer' || interview.slotStartsAt.getTime() > now.getTime() || expiresAt.getTime() <= now.getTime()) {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'This interview is not waiting for your answer');
    }
    const token = await this.consentLinks.createInterviewActionToken(interview.id, 'candidate_check', interview.jobSeeker.phone, expiresAt);
    return { url: publicPageLink('offerCheck', token), purpose, expiresAt };
  }

  /** 3 Dec 2026 (item 38): the owner pays a fee waiting on one of his placements, from the app (the pay page). */
  private async payFeeLink(profile: ScopedProfile, placementId: unknown) {
    if (typeof placementId !== 'string' || !placementId) throw validation('placementId is required', { field: 'placementId' });
    const payment = await this.prisma.payment.findFirst({
      where: { placementId, status: 'pending', type: { in: ['placement_fee', 'replacement_upgrade'] }, placement: { businessId: profile.businessId!, status: 'awaiting_payment' } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (!payment) throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'There is nothing to pay for this worker');
    return { url: publicPageLink('payment', await ensurePayPageToken(this.prisma, payment.id)), purpose: 'pay_fee' as const };
  }

  /**
   * 3 Dec 2026 (deep check item 12): "My signed copy" in the app — the job seeker's or
   * partner's accepted terms, or the business owner's signed agreement — as a 30-minute
   * link the app opens in the secure sheet (with "Save as PDF").
   */
  async signedCopyLink(accountId: string, profileId: string) {
    await this.assertNotDeleting(accountId);
    const profile = await this.scope.profile(accountId, profileId);
    if (profile.kind === 'business') this.scope.assertBusinessOwner(profile);
    const subjectType = profile.kind === 'job_seeker' ? 'job_seeker' : profile.kind === 'business' ? 'business' : 'referral';
    const subjectId = profile.jobSeekerId ?? profile.businessId ?? profile.referralId!;
    try {
      await this.legalCopies.copyFor(subjectType, subjectId);
    } catch {
      throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'There is no signed copy yet');
    }
    return { url: this.legalCopies.linkFor(subjectType, subjectId, this.clock.now()) };
  }

  /**
   * 3 Dec 2026 (deep check item 28): "Where should we pay you?" inside the app.
   * A job seeker owed the ₹499 refund or the joining reward, or a business owed
   * a refund, opens the same payout page the WhatsApp link opens (P08-Payout).
   * The code still goes to the number on the profile. Referral partners give
   * their UPI in their own verification step, so they are not offered this.
   */
  private async payoutLink(profile: ScopedProfile, issuedTo: string) {
    let ownerType: 'job_seeker' | 'business';
    let ownerId: string;
    let ownerName: string;
    let phone: string;
    if (profile.kind === 'job_seeker') {
      const seeker = await this.prisma.jobSeeker.findUniqueOrThrow({ where: { id: profile.jobSeekerId! }, select: { name: true, phone: true } });
      ownerType = 'job_seeker'; ownerId = profile.jobSeekerId!; ownerName = seeker.name; phone = seeker.phone;
    } else if (profile.kind === 'business') {
      this.scope.assertBusinessOwner(profile);
      const business = await this.prisma.business.findUniqueOrThrow({ where: { id: profile.businessId! }, select: { name: true, ownerName: true, phone: true } });
      ownerType = 'business'; ownerId = profile.businessId!; ownerName = business.ownerName || business.name; phone = business.phone;
    } else {
      throw this.kindMismatch('job_seeker');
    }
    const expiresAt = new Date(this.clock.now().getTime() + PAYOUT_APP_LINK_TTL_MS);
    const { token } = await this.publicLinks.create({
      purpose: 'payout_details', subjectType: ownerType, subjectId: ownerId,
      phone, expiresAt, metadata: { ownerName, issuedTo },
    });
    return { url: publicPageLink('payout', token), purpose: 'payout' as const, expiresAt };
  }

  /**
   * 26 Nov (owner): the interview result inside the app. The app gets the same owner-result link
   * the WhatsApp / SMS message carries (P05), for one of this business's own interviews (a branch
   * manager: his branch's), once the result opens — an hour after the start, or the end of the slot
   * if sooner. The code still goes to the number the result belongs to (the branch contact or the
   * business phone), and the result is recorded by the existing P05 endpoints.
   */
  private async interviewResultLink(profile: ScopedProfile, interviewId: unknown) {
    if (typeof interviewId !== 'string' || !interviewId) throw validation('interviewId is required', { field: 'interviewId' });
    const interview = await this.prisma.interview.findFirst({
      where: { id: interviewId, businessId: profile.businessId!, ...(profile.branchId ? { vacancy: { branchId: profile.branchId } } : {}) },
      select: { id: true, status: true, slotStartsAt: true, slotEndsAt: true, resultRecordedAt: true, business: { select: { phone: true } }, vacancy: { select: { branchId: true } } },
    });
    if (!interview) throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'That interview is not one of yours');
    if (interview.status !== 'confirmed' || interview.resultRecordedAt) {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'This interview is no longer waiting for a result');
    }
    const now = this.clock.now();
    const opensAt = interviewResultOpensAt(interview.slotStartsAt, interview.slotEndsAt);
    if (now.getTime() < opensAt.getTime()) {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'You can give the result after the interview', { opensAt: opensAt.toISOString() });
    }
    // The general limit counts links by the profile's subject; result links are kept by interview, so they get their own.
    const recent = await this.prisma.publicLink.count({
      where: { subjectType: 'interview', subjectId: interview.id, purpose: 'interview_owner_result', createdAt: { gt: new Date(now.getTime() - 60 * 60 * 1000) } },
    });
    if (recent >= MAX_LINKS_PER_HOUR) {
      throw new CustomerApiError(HttpStatus.TOO_MANY_REQUESTS, CUSTOMER_ERROR_CODES.LIMIT_REACHED, 'Too many links in an hour. Try again later.');
    }
    const branch = interview.vacancy.branchId
      ? await this.prisma.businessBranch.findUnique({ where: { id: interview.vacancy.branchId }, select: { contactPersonPhone: true } })
      : null;
    const phone = branch?.contactPersonPhone ?? interview.business.phone;
    const policy = await this.pricing.current();
    // The same close time as the WhatsApp link: after it the agent records the result instead.
    const expiresAt = new Date(interview.slotEndsAt.getTime() + policy.interviewResultCloseHours * 60 * 60 * 1000);
    if (expiresAt.getTime() <= now.getTime()) {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'This interview is no longer waiting for a result');
    }
    const token = await this.consentLinks.createInterviewActionToken(interview.id, 'owner_result', phone, expiresAt);
    return { url: publicPageLink('interviewResult', token), purpose: 'interview_result', expiresAt };
  }

  private kindMismatch(kind: string): CustomerApiError {
    return new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.PROFILE_KIND_MISMATCH, `This is for a ${kind} profile`);
  }

  // ─── Call me back ─────────────────────────────────────────────────────

  async requestCallback(accountId: string, body: Body) {
    const topic = body?.topic;
    if (typeof topic !== 'string' || !(CALLBACK_TOPICS as readonly string[]).includes(topic)) {
      throw validation(`topic must be one of ${CALLBACK_TOPICS.join(', ')}`, { field: 'topic' });
    }
    let profileId: string | null = null;
    if (body.profileId !== undefined && body.profileId !== null) {
      profileId = (await this.scope.profile(accountId, String(body.profileId))).id;
    }
    const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null;
    if (note && note.length > 200) throw validation('note is too long (200 characters at most)', { field: 'note' });
    // No ID numbers in a free-text note (never a raw Aadhaar).
    if (note && /\d{9,}/.test(note.replace(/[\s-]/g, ''))) throw validation('Do not write ID or phone numbers in the note', { field: 'note' });
    const from = body.preferredFrom ?? null;
    const to = body.preferredTo ?? null;
    for (const [field, value] of [['preferredFrom', from], ['preferredTo', to]] as const) {
      if (value !== null && (typeof value !== 'string' || !HHMM.test(value) || minutes(value) < 9 * 60 || minutes(value) > 21 * 60)) {
        throw validation(`${field} must be a time between 09:00 and 21:00`, { field });
      }
    }
    if (typeof from === 'string' && typeof to === 'string' && minutes(from) >= minutes(to)) {
      throw validation('preferredFrom must be before preferredTo', { field: 'preferredFrom' });
    }
    const open = await this.prisma.customerCallbackRequest.findFirst({
      // A "worker left" call (contract 8.2) is its own request and does not stand in for this one.
      where: { accountId, status: { in: ['open', 'assigned'] }, topic: { not: 'worker_left' } },
      select: { id: true, status: true, createdAt: true },
    });
    if (open) return { created: false, body: open };
    const created = await this.prisma.customerCallbackRequest.create({
      data: { accountId, profileId, topic, note, preferredFrom: from as string | null, preferredTo: to as string | null },
      select: { id: true, status: true, createdAt: true },
    });
    return { created: true, body: created };
  }

  async listCallbacks(accountId: string) {
    return this.prisma.customerCallbackRequest.findMany({
      where: { accountId },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { id: true, topic: true, status: true, preferredFrom: true, preferredTo: true, createdAt: true, doneAt: true },
    });
  }

  // ─── Delete my account ────────────────────────────────────────────────

  /** True while a linked job seeker's 30-day guarantee is running (deleting ends the refund). */
  private async guaranteeRunning(accountId: string): Promise<boolean> {
    const profiles = await this.prisma.customerProfile.findMany({
      where: { accountId, status: 'active', kind: 'job_seeker' },
      select: { jobSeeker: { select: { paymentReceivedAt: true, guaranteeStartsAt: true, status: true } } },
    });
    const policy = await this.pricing.current();
    const now = this.clock.now();
    return profiles.some(({ jobSeeker }) => {
      if (!jobSeeker?.paymentReceivedAt || ACTIVE_JOB_SEEKER_STATUSES_ENDED.includes(jobSeeker.status)) return false;
      // Rev 211: paid and waiting for the ID check — his ₹499 can still come back on request, so deleting gives that up.
      if (!jobSeeker.guaranteeStartsAt) return jobSeeker.status === PAID_WAITING_ID;
      return now.getTime() <= refundGuaranteeDeadline(jobSeeker.guaranteeStartsAt, policy.jobSeekerGuaranteeDays).getTime();
    });
  }

  /** A refund owed and not yet paid on one of my job seeker profiles: it is still paid, then the deletion completes. */
  private async refundOwed(accountId: string): Promise<boolean> {
    const profiles = await this.prisma.customerProfile.findMany({
      where: { accountId, status: 'active', kind: 'job_seeker' },
      select: { id: true, accountId: true, kind: true, role: true, jobSeekerId: true, businessId: true, branchId: true, referralId: true },
    });
    for (const profile of profiles) {
      const home = await this.homes.jobSeekerHome(profile as Parameters<CustomerHomeService['jobSeekerHome']>[0]);
      if (home.refund.state === 'due' || home.refund.state === 'with_finance') return true;
    }
    return false;
  }

  async deletionInfo(accountId: string) {
    const [running, owed, account, open] = await Promise.all([
      this.guaranteeRunning(accountId),
      this.refundOwed(accountId),
      this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { phone: true, phoneVerifiedAt: true, identities: { select: { provider: true } } } }),
      this.prisma.customerDeletionRequest.findFirst({
        where: { accountId, status: { in: ['requested', 'in_progress'] } },
        select: { id: true, status: true, createdAt: true },
      }),
    ]);
    const proof = account.phone && account.phoneVerifiedAt ? 'otp' : account.identities.some((i) => i.provider === 'apple') && !account.identities.some((i) => i.provider === 'google') ? 'apple' : 'google';
    return {
      guaranteeRunning: running,
      endsRefund: running,
      refundOwed: owed,
      // An owed refund is still paid; the account is deleted only after it is paid (rule for now, the owner may change it).
      completesAfterRefund: owed,
      warningRequired: running || owed,
      proof,
      keptByLaw: ['payments', 'invoices', 'refunds', 'payouts'],
      openRequest: open,
    };
  }

  async requestDeletion(accountId: string, sessionId: string, body: Body) {
    const open = await this.prisma.customerDeletionRequest.findFirst({
      where: { accountId, status: { in: ['requested', 'in_progress'] } },
      select: { id: true },
    });
    if (open) throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.DELETION_PENDING, 'A deletion request is already open', { id: open.id });
    const info = await this.deletionInfo(accountId);
    const acknowledged = body?.refundLossAcknowledged === true;
    // The warning comes before the proof is used up, so a person who changes their mind keeps nothing half done.
    if (info.warningRequired && !acknowledged) {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.GUARANTEE_WARNING_REQUIRED,
        info.guaranteeRunning
          ? 'Deleting your account now ends your ₹499 refund guarantee'
          : 'Your refund is still owed: it will be paid first, and your account is deleted after it is paid',
        { guaranteeRunning: info.guaranteeRunning, refundOwed: info.refundOwed });
    }
    const reason = typeof body?.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 300) : null;
    let proof: string = 'otp';
    if (info.proof === 'otp') {
      await this.signIn.consumeStepUp(sessionId, 'delete_account');
    } else {
      // A Google- or Apple-only account has no mobile to send a code to: a fresh sign-in is the proof.
      proof = await this.signIn.assertFreshExternalProof(accountId, (body?.proof ?? {}) as { provider?: unknown; idToken?: unknown; nonce?: unknown });
    }
    const now = this.clock.now();
    const created = await this.prisma.$transaction(async (tx) => {
      const request = await tx.customerDeletionRequest.create({
        data: {
          accountId, reason, proof,
          guaranteeRunning: info.guaranteeRunning,
          refundOwedAtRequest: info.refundOwed,
          refundLossAcknowledged: info.warningRequired && acknowledged,
          otpVerifiedAt: now,
        },
        select: { id: true, status: true, createdAt: true },
      });
      await tx.customerAccount.update({ where: { id: accountId }, data: { status: 'deletion_requested' } });
      // Other phones are signed out; this one stays signed in so the person can see or cancel the request.
      await tx.customerSession.updateMany({ where: { accountId, revokedAt: null, id: { not: sessionId } }, data: { revokedAt: now, endedReason: 'deleted' } });
      // No phone of an account being deleted keeps a push token, this one included (owner rule;
      // notification privacy review H2). Cancelling the deletion lets the app save it again.
      await tx.customerDevice.updateMany({ where: { accountId, pushToken: { not: null } }, data: { pushToken: null, pushTokenUpdatedAt: now } });
      return request;
    });
    await this.audit.log({
      actorId: `customer:${accountId}`, action: 'customer.deletion_requested', entityType: 'customer_account', entityCode: accountId,
      after: { guaranteeRunning: info.guaranteeRunning, refundOwed: info.refundOwed, proof },
    });
    return { ...created, completesAfterRefund: info.refundOwed };
  }

  /** POST /me/deletion/cancel: before the back office has started on it. */
  async cancelDeletion(accountId: string) {
    const open = await this.prisma.customerDeletionRequest.findFirst({
      where: { accountId, status: 'requested' },
      select: { id: true },
    });
    if (!open) {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'There is no deletion request that can still be cancelled');
    }
    const now = this.clock.now();
    await this.prisma.$transaction([
      this.prisma.customerDeletionRequest.update({ where: { id: open.id }, data: { status: 'cancelled', cancelledAt: now } }),
      this.prisma.customerAccount.update({ where: { id: accountId }, data: { status: 'active' } }),
    ]);
    await this.audit.log({ actorId: `customer:${accountId}`, action: 'customer.deletion_cancelled', entityType: 'customer_account', entityCode: accountId });
    return { id: open.id, status: 'cancelled' };
  }

  // ─── The business's shifts (17 Nov) ───────────────────────────────────

  /** The owner's own business shifts: name and start / end time ("Morning 07:00–15:00"). */
  async listShifts(accountId: string, profileId: string) {
    const profile = await this.businessProfile(accountId, profileId);
    return { shifts: await this.shifts.list(profile.businessId!) };
  }

  async addShift(accountId: string, profileId: string, body: Body) {
    await this.assertNotDeleting(accountId);
    const profile = await this.businessProfile(accountId, profileId);
    return this.customerShiftError(() => this.shifts.create(profile.businessId!, body ?? {}, { accountId }));
  }

  async changeShift(accountId: string, profileId: string, shiftId: string, body: Body) {
    await this.assertNotDeleting(accountId);
    const profile = await this.businessProfile(accountId, profileId);
    return this.customerShiftError(() => this.shifts.update(profile.businessId!, shiftId, body ?? {}, { accountId }));
  }

  async removeShift(accountId: string, profileId: string, shiftId: string) {
    await this.assertNotDeleting(accountId);
    const profile = await this.businessProfile(accountId, profileId);
    await this.customerShiftError(() => this.shifts.remove(profile.businessId!, shiftId, { accountId }));
  }

  /** The staff service's coded errors in the customer API's shape (docs/customer-app-api.md). */
  private async customerShiftError<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof HttpException) || error instanceof CustomerApiError) throw error;
      const response = error.getResponse() as { code?: string; message?: string; fields?: string[] };
      const message = typeof response === 'object' && response?.message ? String(response.message) : error.message;
      switch (response?.code) {
        case 'SHIFT_INVALID':
          throw new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, message, { field: response.fields?.[0] ?? 'name', fields: response.fields ?? [] });
        case 'SHIFT_NAME_TAKEN':
          throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.VALIDATION, message, { field: 'name' });
        case 'SHIFT_LIMIT':
          throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.LIMIT_REACHED, message);
        case 'SHIFT_NOT_FOUND':
          throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.VALIDATION, message, { field: 'shiftId' });
        default:
          throw error;
      }
    }
  }

  // ─── Vacancy drafts (business) ────────────────────────────────────────

  private async businessProfile(accountId: string, profileId: string) {
    return this.scope.profile(accountId, profileId, 'business');
  }

  private draftForm(profile: { branchId: string | null; businessId: string | null }, raw: unknown): Record<string, unknown> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw validation('form is required', { field: 'form' });
    const form: Record<string, unknown> = {};
    for (const field of VACANCY_FIELDS) {
      const value = (raw as Record<string, unknown>)[field];
      if (value !== undefined) form[field] = value;
    }
    if (profile.branchId) form.branchId = profile.branchId;
    if (JSON.stringify(form).length > 20_000) throw validation('form is too large', { field: 'form' });
    return form;
  }

  private async assertBranch(profile: { businessId: string | null }, form: Record<string, unknown>) {
    if (form.branchId === undefined || form.branchId === null) return;
    const branch = typeof form.branchId === 'string'
      ? await this.prisma.businessBranch.findFirst({ where: { id: form.branchId, businessId: profile.businessId! }, select: { id: true } })
      : null;
    if (!branch) throw validation('branchId must be a branch of this business', { field: 'branchId' });
  }

  /** The legal minimum for the business's zone and the trade's level (rev 193). */
  private async warnings(form: Record<string, unknown>, businessId: string) {
    if (typeof form.tradeSkill !== 'string' || typeof form.salaryMinPaise !== 'number') return { belowLegalMinimum: false, legalMinimumPaise: null };
    const check = await this.vacancyConfirmation.checkLegalMinimum(form.tradeSkill, form.salaryMinPaise, typeof form.salaryPeriod === 'string' ? form.salaryPeriod : null, { businessId });
    return { belowLegalMinimum: check.below, legalMinimumPaise: check.legalMinimumPaise };
  }

  async createDraft(accountId: string, profileId: string, body: Body) {
    await this.assertNotDeleting(accountId);
    const profile = await this.businessProfile(accountId, profileId);
    const open = await this.prisma.customerVacancyDraft.count({ where: { accountId, status: 'draft' } });
    if (open >= MAX_OPEN_DRAFTS) {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.LIMIT_REACHED, `At most ${MAX_OPEN_DRAFTS} vacancy drafts at a time. Post or delete one first.`);
    }
    const form = this.draftForm(profile, body?.form);
    await this.assertBranch(profile, form);
    const draft = await this.prisma.customerVacancyDraft.create({
      data: { accountId, profileId: profile.id, businessId: profile.businessId!, branchId: (form.branchId as string | undefined) ?? null, form: form as Prisma.InputJsonValue },
      select: { id: true, status: true, form: true, updatedAt: true },
    });
    return { ...draft, warnings: await this.warnings(form, profile.businessId!) };
  }

  private async ownDraft(accountId: string, profileId: string, draftId: string) {
    const profile = await this.businessProfile(accountId, profileId);
    const draft = typeof draftId === 'string' && draftId.length <= 64
      ? await this.prisma.customerVacancyDraft.findFirst({
          where: { id: draftId, businessId: profile.businessId!, status: 'draft', ...(profile.branchId ? { branchId: profile.branchId } : {}) },
        })
      : null;
    if (!draft) throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.PROFILE_NOT_FOUND, 'Draft not found');
    return { profile, draft };
  }

  async updateDraft(accountId: string, profileId: string, draftId: string, body: Body) {
    await this.assertNotDeleting(accountId);
    const { profile, draft } = await this.ownDraft(accountId, profileId, draftId);
    const form = this.draftForm(profile, body?.form);
    await this.assertBranch(profile, form);
    const updated = await this.prisma.customerVacancyDraft.update({
      where: { id: draft.id },
      data: { form: form as Prisma.InputJsonValue, branchId: (form.branchId as string | undefined) ?? null },
      select: { id: true, status: true, form: true, updatedAt: true },
    });
    return { ...updated, warnings: await this.warnings(form, profile.businessId!) };
  }

  async discardDraft(accountId: string, profileId: string, draftId: string): Promise<void> {
    const { draft } = await this.ownDraft(accountId, profileId, draftId);
    await this.prisma.customerVacancyDraft.update({ where: { id: draft.id }, data: { status: 'discarded' } });
  }

  async confirmDraft(accountId: string, sessionId: string, profileId: string, draftId: string, body: Body) {
    await this.assertNotDeleting(accountId);
    const { draft } = await this.ownDraft(accountId, profileId, draftId);
    const form = draft.form as Record<string, unknown>;
    const dto = { ...form, ownerToldMinimumWage: body?.ownerToldMinimumWage === true } as unknown as CreateVacancyDto;
    // Everything that can be checked is checked before the fresh code is used up.
    try {
      this.vacancies.validateCreateInput(dto);
    } catch (error) {
      throw this.asValidation(error);
    }
    const warnings = await this.warnings(form, draft.businessId);
    if (warnings.belowLegalMinimum && body?.ownerToldMinimumWage !== true) {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.BELOW_MINIMUM_WAGE_TICK_REQUIRED,
        'The salary is below the legal minimum wage. Tick that you know the legal minimum wage to post it.', { legalMinimumPaise: warnings.legalMinimumPaise });
    }
    const account = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { phone: true } });
    const contactPhone = draft.branchId
      ? (await this.prisma.businessBranch.findUniqueOrThrow({ where: { id: draft.branchId }, select: { contactPersonPhone: true } })).contactPersonPhone
      : (await this.prisma.business.findUniqueOrThrow({ where: { id: draft.businessId }, select: { phone: true } })).phone;
    if (!account.phone || account.phone.slice(-10) !== contactPhone.replace(/\D/g, '').slice(-10)) {
      // The OTP proof is the contact person's phone (C8): only they confirm.
      throw new CustomerApiError(HttpStatus.FORBIDDEN, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'Only the contact person for this vacancy can post it');
    }
    // One confirmation per draft, even with two taps at once.
    const claimed = await this.prisma.customerVacancyDraft.updateMany({ where: { id: draft.id, status: 'draft' }, data: { status: 'confirming' } });
    if (claimed.count !== 1) throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.VALIDATION, 'This draft is already being posted');
    let vacancyId: string | null = null;
    try {
      await this.signIn.consumeStepUp(sessionId, 'confirm_vacancy');
      const vacancy = await this.vacancies.create(draft.businessId, dto, `customer:${accountId}`, { selfRegisteredByAccountId: accountId });
      vacancyId = vacancy.id;
      const confirmed = await this.vacancyConfirmation.confirmInApp(vacancy.id, account.phone, `customer:${accountId}`, vacancy.updatedAt);
      await this.prisma.customerVacancyDraft.update({ where: { id: draft.id }, data: { status: 'confirmed', vacancyId: vacancy.id, confirmedAt: this.clock.now() } });
      return { vacancy: { code: confirmed.code, status: confirmed.status } };
    } catch (error) {
      // Undo: a vacancy that was created but not confirmed is cancelled, and the draft is a draft again.
      if (vacancyId) {
        await this.prisma.vacancy.updateMany({ where: { id: vacancyId, status: 'awaiting_confirmation' }, data: { status: 'cancelled' } });
      }
      await this.prisma.customerVacancyDraft.updateMany({ where: { id: draft.id, status: 'confirming' }, data: { status: 'draft' } });
      throw this.asValidation(error);
    }
  }

  private asValidation(error: unknown): unknown {
    if (error instanceof HttpException && error.getStatus() === HttpStatus.BAD_REQUEST && !(error instanceof CustomerApiError)) {
      const response = error.getResponse();
      const message = typeof response === 'string' ? response : String((response as { message?: unknown }).message ?? error.message);
      return validation(message);
    }
    return error;
  }
}

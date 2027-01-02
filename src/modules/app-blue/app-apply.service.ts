import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { appPaymentsOn, assertAppPaymentsOn } from '../../common/customer-auth/app-payment';
import { jobSeekersFree } from '../../common/customer-auth/app-interviews';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { customerPhoneProven } from '../../common/customer-auth/customer-signin-mode';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { AadhaarQrService } from '../aadhaar-qr/aadhaar-qr.service';
import { OtherIdService } from '../aadhaar-qr/other-id.service';
import { assertNoOpenBanReview } from '../conduct/permanent-ban.check';
import { ConsentLinkService } from '../consent/consent-link.service';
import { ConsentService } from '../consent/consent.service';
import { idPassedAt } from '../job-seeker/guarantee-start';
import { JobSeekerService } from '../job-seeker/job-seeker.service';
import { REACTIVATABLE_STATUSES } from '../job-seeker/job-seeker.status';
import { RegistrationJourneyService } from '../job-seeker/registration-journey.service';
import type { JourneyStatus } from '../job-seeker/registration-journey';
import { LegalDocumentService } from '../legal/legal-document.service';
import { assertTermsCurrent } from '../legal/legal-status';
import { UpiCollectionService } from '../payment/upi-collection.service';
import { PricingService } from '../pricing/pricing.service';
import { RegistrationStepsPolicy } from '../registration-steps/registration-steps.policy';
import { fail, featureOff, invalid, notAllowed, payToApplyOn } from './app-blue.switches';
import { AppLegalService } from './app-legal.service';
import type { AppPermission } from './app-permissions';
import { AppPermissionsService } from './app-permissions.service';

type Body = Record<string, unknown> | null | undefined;
type Photo = { buffer: Buffer; mimetype: string } | undefined;
/** In the order they are done today: permissions, selfie, payment, ID (the owner has not changed this order). */
export type ApplyStep = 'permissions' | 'selfie' | 'payment' | 'id_check';
const NEEDED: readonly AppPermission[] = ['account', 'profile', 'id_check'];

/** The steps' own services answer in the words of the link pages. The app gets the same words with a code. */
export function asAppError(error: unknown): unknown {
  if (error instanceof CustomerApiError || !(error instanceof HttpException) || error.getStatus() >= 500) return error;
  const body = error.getResponse();
  if (typeof body === 'object' && body && typeof (body as { code?: unknown }).code === 'string') return error;
  const text = typeof body === 'string' ? body : (body as { message?: unknown }).message;
  const message = Array.isArray(text) ? text.join('; ') : String(text ?? error.message);
  return error.getStatus() === HttpStatus.BAD_REQUEST ? fail(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, message) : notAllowed(message);
}

/**
 * Before the first application (docs/customer-app-api.md §30.2; switch app_pay_to_apply, off by default: 404 FEATURE_OFF). Looking
 * is free; an application goes out only after the registration fee, in full and once, and a passed ID check. The amounts, the
 * payment request, Finance's matching, the 30 days and the ID check are the ones every registration uses; this service only
 * decides when, and lets the signed-in person do the steps without another link or code.
 */
@Injectable()
export class AppApplyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly switches: RuntimeSwitchService,
    private readonly audit: AuditService,
    private readonly clock: CustomerAuthClock,
    private readonly pricing: PricingService,
    private readonly permissions: AppPermissionsService,
    private readonly appLegal: AppLegalService,
    private readonly legal: LegalDocumentService,
    private readonly consent: ConsentService,
    private readonly links: ConsentLinkService,
    private readonly journey: RegistrationJourneyService,
    private readonly steps: RegistrationStepsPolicy,
    private readonly jobSeekers: JobSeekerService,
    private readonly upi: UpiCollectionService,
    private readonly aadhaar: AadhaarQrService,
    private readonly otherIds: OtherIdService,
  ) {}

  on(): Promise<boolean> {
    return payToApplyOn(this.switches);
  }

  // ─── May he apply? ────────────────────────────────────────────────────

  private async stand(jobSeekerId: string) {
    const [seeker, free] = await Promise.all([
      this.prisma.jobSeeker.findUniqueOrThrow({ where: { id: jobSeekerId }, select: { status: true, paymentReceivedAt: true, photoStoragePath: true, storeReview: true } }),
      jobSeekersFree(this.switches),
    ]);
    const back = REACTIVATABLE_STATUSES.includes(seeker.status);
    return {
      seeker,
      free,
      /** Left after 3 hits, a refund or a job of his own: he pays again to come back. */
      back,
      paid: free || (seeker.paymentReceivedAt !== null && !back),
      // A store reviewer has no Indian ID to show and never meets a real business.
      idPassed: seeker.storeReview || (await idPassedAt(this.prisma, jobSeekerId)) !== null,
    };
  }

  async ready(jobSeekerId: string): Promise<boolean> {
    const { paid, idPassed } = await this.stand(jobSeekerId);
    return paid && idPassed;
  }

  /**
   * Called when he taps Apply on a job that suits. Not ready yet: the tap is kept (it goes to the business by itself when the
   * fee and the ID are done) and 409 says what is missing.
   */
  async assertMayApply(accountId: string, jobSeekerId: string, vacancyId: string): Promise<void> {
    if (!(await this.on())) return;
    const { paid, idPassed } = await this.stand(jobSeekerId);
    if (paid && idPassed) return;
    const pair = { jobSeekerId_vacancyId: { jobSeekerId, vacancyId } };
    await this.prisma.appHeldApplication.upsert({
      where: pair, create: { jobSeekerId, vacancyId, accountId }, update: { accountId, status: 'waiting', droppedReason: null, settledAt: null },
    });
    const missing: ApplyStep[] = [...(paid ? [] : ['payment' as const]), ...(idPassed ? [] : ['id_check' as const])];
    throw fail(
      HttpStatus.CONFLICT, paid ? CUSTOMER_ERROR_CODES.ID_FIRST : CUSTOMER_ERROR_CODES.PAY_FIRST,
      paid ? 'Your ID check comes first. Your application is kept and goes to the business after it.' : 'The registration fee comes first. Your application is kept and goes to the business after it.',
      { missing, held: true },
    );
  }

  // ─── Where he stands ──────────────────────────────────────────────────

  private async mine(accountId: string, profileId: string): Promise<string> {
    if (!(await this.on())) throw featureOff();
    const jobSeekerId = (await this.scope.profile(accountId, profileId, 'job_seeker')).jobSeekerId!;
    return jobSeekerId;
  }

  private async missingPermissions(jobSeekerId: string): Promise<string[]> {
    if (await this.permissions.on()) return this.permissions.missing('job_seeker', jobSeekerId, NEEDED);
    return (await this.consent.hasAllRequired('job_seeker', jobSeekerId)) ? [] : ['consent_page'];
  }

  async status(accountId: string, profileId: string) {
    const jobSeekerId = await this.mine(accountId, profileId);
    const [{ seeker, free, back, paid, idPassed }, policy, permissions, journey, open, paymentsOn, held] = await Promise.all([
      this.stand(jobSeekerId),
      this.pricing.current(),
      this.missingPermissions(jobSeekerId),
      this.journey.status(jobSeekerId, true) as Promise<JourneyStatus>,
      this.prisma.payment.findFirst({
        where: { jobSeekerId, type: 'activation', status: 'pending', upiReference: { not: null } }, orderBy: { createdAt: 'desc' }, select: { id: true, payerUtrHint: true, expectedAmountPaise: true },
      }),
      appPaymentsOn(this.switches),
      this.prisma.appHeldApplication.count({ where: { jobSeekerId, status: 'waiting' } }),
    ]);
    const selfie = seeker.photoStoragePath !== null || seeker.storeReview;
    const missing: ApplyStep[] = [
      ...(permissions.length && !(paid && idPassed) ? ['permissions' as const] : []),
      ...(selfie || (paid && idPassed) ? [] : ['selfie' as const]),
      ...(paid ? [] : ['payment' as const]),
      ...(idPassed ? [] : ['id_check' as const]),
    ];
    return {
      ready: paid && idPassed,
      missing,
      missingPermissions: permissions,
      fee: {
        /** free: nothing to pay; paid; confirming: he typed a UPI number and Finance looks; pending: asked, not paid; due. */
        state: free ? 'free' : paid ? 'paid' : open?.payerUtrHint ? 'confirming' : open ? 'pending' : 'due',
        amountPaise: free ? 0 : policy.activationFeePaise,
        again: back,
        paymentId: paid ? null : open?.id ?? null,
        payPageToken: !paid && open && paymentsOn ? await this.upi.payPageToken(open.id) : null,
        paymentsOn,
      },
      id: { selfie, passed: idPassed, lastResult: journey.idCheck.lastResult, withTeam: !idPassed && journey.idCheck.waitingForTeamLead, anotherIdRequested: journey.idCheck.anotherIdRequested },
      stopped: journey.stopped,
      waitingForWork: journey.waitingForTrade,
      heldApplications: held,
    };
  }

  // ─── The fee ──────────────────────────────────────────────────────────

  /** What he agrees to and pays, before the payment: the numbers of his own "suitable offer", and the text to agree to. */
  async terms(accountId: string, profileId: string) {
    const jobSeekerId = await this.mine(accountId, profileId);
    const policy = await this.pricing.current();
    const seeker = await this.prisma.jobSeeker.findUniqueOrThrow({
      where: { id: jobSeekerId }, select: { guaranteeFloorPaise: true, travelDistanceKm: true, shiftPreference: true, trades: { select: { trade: true }, orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] } },
    });
    const text = await this.text();
    return {
      amountPaise: policy.activationFeePaise,
      offer: { works: seeker.trades.map((row) => row.trade), withinKm: seeker.travelDistanceKm, shift: seeker.shiftPreference, payFromPaise: seeker.guaranteeFloorPaise, days: policy.jobSeekerGuaranteeDays },
      document: { key: text.key, version: text.version, textHash: text.hash },
    };
  }

  /** The app's own terms while their switch is on, else the terms in use today in the app's wording. */
  private async text() {
    return (await this.appLegal.on()) ? this.appLegal.render('app_job_seeker_terms') : this.legal.render('job_seeker_terms', 'en', {}, undefined, { app: true });
  }

  /**
   * He ticked the terms: they are kept word for word, and the request for the whole fee is made (or the open one is used again).
   * Nothing is sent to anyone. It counts as paid only when Finance finds the money, as for every payment.
   */
  async pay(accountId: string, sessionId: string, profileId: string, body: Body) {
    const jobSeekerId = await this.mine(accountId, profileId);
    const account = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { status: true, phone: true, phoneVerifiedAt: true } });
    if (account.status === 'deletion_requested') throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.DELETION_PENDING, 'This account is being deleted. Cancel the deletion first.');
    if (!customerPhoneProven(account)) throw fail(HttpStatus.FORBIDDEN, CUSTOMER_ERROR_CODES.PHONE_REQUIRED, 'Confirm your mobile number with a code first');
    const stand = await this.stand(jobSeekerId);
    if (stand.paid) throw notAllowed('There is nothing to pay', { why: stand.free ? 'free' : 'paid' });
    if (stand.seeker.status === 'banned') throw notAllowed('This cannot be done now. Talk to Laboura in Help.');
    await assertAppPaymentsOn(this.switches);
    if (body?.acceptTerms !== true) throw invalid('Tick that you have read the terms and agree', 'acceptTerms');
    const missing = await this.missingPermissions(jobSeekerId);
    if (missing.length) throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.PERMISSION_FIRST, 'Your permission comes first', { missing });
    if (!stand.seeker.photoStoragePath && !stand.seeker.storeReview) throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.SELFIE_FIRST, 'Take your selfie first');
    await assertNoOpenBanReview(this.prisma, 'job_seeker', jobSeekerId);
    const seeker = await this.prisma.jobSeeker.findUniqueOrThrow({ where: { id: jobSeekerId } });
    const policy = await this.pricing.current();
    await this.jobSeekers.assertIdReadyForPayment(seeker, policy.adultMinimumAge).catch((error: unknown) => { throw asAppError(error); });
    if (seeker.guaranteeFloorPaise === null) throw notAllowed('We add your kind of work first. Then you can apply.', { why: 'work_being_added' });

    const ownTerms = await this.appLegal.on();
    const text = await this.text();
    if (text.hash !== body.textHash) throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.TEXT_CHANGED, 'This text changed. Load it again.', { field: 'textHash' });
    // The terms in use today may ask for a fresh agreement first (RECONSENT_REQUIRED), as on a link.
    if (!ownTerms) await assertTermsCurrent(this.prisma, 'job_seeker', jobSeekerId);

    // Someone added on a call may have a link that asks for no ID check; the app always does, so its own link is the latest one.
    if (!(await this.steps.requiredForSeeker(jobSeekerId))) await this.links.createLink(jobSeekerId, { sms: false, issuedTo: `customer:${accountId}`, revokeOthers: false });

    const at = this.clock.now();
    await this.prisma.jobSeeker.update({
      where: { id: jobSeekerId },
      data: { termsAcceptedAt: at, termsAcceptedFloorPaise: seeker.guaranteeFloorPaise, termsAcceptedVersion: text.version, termsAcceptedLanguage: 'en', termsAcceptedHash: text.hash },
    });
    if (ownTerms) {
      await this.appLegal.keep(await this.appLegal.textFor('app_job_seeker_terms', body.textHash), {
        subjectType: 'job_seeker', subjectId: jobSeekerId, context: 'payment_terms', purposes: ['guarantee_terms'], sessionId, phone: account.phone, at,
      });
    } else {
      await this.legal.recordAcceptance({
        subjectType: 'job_seeker', subjectId: jobSeekerId, rendered: { ...text, key: 'job_seeker_terms', language: 'en' }, context: 'payment_terms', method: 'in_app', otpRequestId: null, purposes: ['guarantee_terms'], acceptedAt: at,
      });
    }
    const request = await this.upi.prepareRequest({
      type: 'activation', subjectType: 'job_seeker', subjectId: jobSeekerId, amountPaise: policy.activationFeePaise, city: seeker.city, jobSeekerId, ...(stand.back ? { reactivation: true } : {}),
    });
    await this.audit.log({
      actorId: `customer:${accountId}`, action: 'customer.app_fee_asked', entityType: 'job_seeker', entityCode: seeker.code, city: seeker.city,
      after: { paymentCode: request.payment.code, amountPaise: policy.activationFeePaise, termsVersion: text.version, termsHash: text.hash, again: stand.back },
      changedFields: ['termsAcceptedAt', 'termsAcceptedVersion', 'termsAcceptedHash'],
    });
    return { paymentId: request.payment.id, amountPaise: policy.activationFeePaise, payPageToken: await this.upi.payPageToken(request.payment.id), state: request.payment.payerUtrHint ? 'confirming' : 'pending' };
  }

  // ─── Selfie and ID, by the signed-in person ───────────────────────────

  private async forId(accountId: string, profileId: string): Promise<string> {
    const jobSeekerId = await this.mine(accountId, profileId);
    const account = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { status: true, phone: true, phoneVerifiedAt: true } });
    if (account.status === 'deletion_requested') throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.DELETION_PENDING, 'This account is being deleted. Cancel the deletion first.');
    // The same proof the link page asks for: this number is his.
    if (!customerPhoneProven(account)) throw fail(HttpStatus.FORBIDDEN, CUSTOMER_ERROR_CODES.PHONE_REQUIRED, 'Confirm your mobile number with a code first');
    const missing = await this.missingPermissions(jobSeekerId);
    if (missing.length) throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.PERMISSION_FIRST, 'Your permission comes first', { missing });
    return jobSeekerId;
  }

  async selfie(accountId: string, profileId: string, photo: Photo, body: Body) {
    const jobSeekerId = await this.forId(accountId, profileId);
    if (body?.captureSource !== 'live_camera') throw invalid('Take the selfie with the camera. A saved picture is not accepted.', 'captureSource');
    if (!photo) throw invalid('A photo is needed', 'photo');
    await this.jobSeekers.uploadPhoto(jobSeekerId, photo, `customer:${accountId}`).catch((error: unknown) => { throw asAppError(error); });
    return this.status(accountId, profileId);
  }

  async aadhaarQr(accountId: string, profileId: string, body: Body) {
    const jobSeekerId = await this.forId(accountId, profileId);
    return this.aadhaar.checkJobSeeker(jobSeekerId, body?.qrText, { channel: 'link' }).catch((error: unknown) => { throw asAppError(error); });
  }

  async otherIdNonce(accountId: string, profileId: string) {
    return this.otherIds.issueCaptureNonce('job_seeker', await this.forId(accountId, profileId));
  }

  async otherId(accountId: string, profileId: string, photo: Photo, body: Body) {
    const jobSeekerId = await this.forId(accountId, profileId);
    return this.otherIds
      .submitForJobSeeker(jobSeekerId, { idType: body?.idType, idNumber: body?.idNumber, captureSource: body?.captureSource, captureNonce: body?.captureNonce, photo }, { channel: 'link' })
      .catch((error: unknown) => { throw asAppError(error); });
  }
}

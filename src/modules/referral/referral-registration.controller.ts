import { ID_PHOTO_EXPIRED_REASON } from '../aadhaar-qr/id-check-photo.service';
import { legalCopyLink } from '../legal/legal-copy-link';
import { partnerIdCheckConsentId } from '../consent/partner-id-consent';
import { LegalDocumentService } from '../legal/legal-document.service';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  Optional,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import { pageContextFrom, pageGateAnswerBody, PageGateService } from '../../common/page-gate/page-gate.service';
import { FileInterceptor } from '@nestjs/platform-express';
import { PublicLinkStoreService } from '../../common/public-link-store.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OtpService } from '../../common/otp/otp.service';
import { AuditService } from '../../common/audit/audit.service';
import { ConsentClock } from '../consent/consent-clock';
import { ConsentService } from '../consent/consent.service';
import { PayoutAccountService } from '../payout-account/payout-account.service';
import { CANDIDATE_PHOTO_STORAGE, CandidatePhotoStorage } from '../job-seeker/photo-storage';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { Public } from '../../common/rbac/public.decorator';
import { CheckLinkBeforeUpload } from '../../common/public-link-upload.guard';
import { PricingService } from '../pricing/pricing.service';
import { detectSelfieImageType } from '../../common/image-type';
import { publicLanguage, shortNameOf } from '../job-seeker/registration-journey';
import { AadhaarQrService } from '../aadhaar-qr/aadhaar-qr.service';
import { OtherIdService } from '../aadhaar-qr/other-id.service';
import { Under18StopService } from '../aadhaar-qr/under18-stop.service';

@Controller()
export class ReferralRegistrationController {
  constructor(
    private readonly links: PublicLinkStoreService,
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly audit: AuditService,
    private readonly clock: ConsentClock,
    private readonly consent: ConsentService,
    private readonly payouts: PayoutAccountService,
    @Inject(CANDIDATE_PHOTO_STORAGE) private readonly photos: CandidatePhotoStorage,
    private readonly pricing: PricingService,
    private readonly aadhaarQr: AadhaarQrService,
    private readonly otherIds: OtherIdService,
    private readonly stops: Under18StopService,
    @Optional() private readonly legal?: LegalDocumentService,
    @Optional() private readonly pageGate?: PageGateService,
  ) {}

  /**
   * Where the partner's one link stands (web: /p/partner/:token and each
   * step after it). Without a verified code to their own number it shows only
   * the masked number, the language and whether everything is done.
   */
  @Get('referral-registration/:token/status')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async getLinkStatus(@Param('token') token: string, @Query('requestId') requestId: string | undefined, @Req() req?: Request) {
    const link = await this.requireLink(token);
    // NO_CODE_PROOF: the page gate decides (his number proved, at most 2 browsers); off: the partner's code, as before.
    const gated = await this.admit(link, req);
    if (gated ? !gated.open : !(await this.otp.isVerifiedForPage(requestId, link.phone, token))) {
      const done = await this.status(link.subjectId);
      return {
        valid: true,
        otpRequired: gated ? false : true,
        maskedPhone: this.maskPhone(link.phone ?? ''),
        language: publicLanguage(link.language),
        registrationComplete: done.currentStep === 'complete',
        ...(gated ? { pageGate: pageGateAnswerBody(gated) } : {}),
      };
    }
    const open = await this.publicStatus(link);
    return gated ? Object.assign({}, open, { pageGate: pageGateAnswerBody(gated) }) : open;
  }

  /** The partner types the code sent to their own number (POST /consent/send-otp); the answer is the open status. */
  @Post('referral-registration/:token/verify-otp')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async verifyOtp(@Param('token') token: string, @Body() body: { requestId?: string; code?: string }) {
    const link = await this.requireLink(token);
    if (!body?.requestId || !body.code || !/^\d{4,8}$/.test(body.code)) throw new BadRequestException('Type the code from the SMS');
    const ok = await this.otp.verifyOtp(body.requestId, body.code);
    if (!ok || !(await this.otp.isVerifiedForPage(body.requestId, link.phone, token))) {
      throw new BadRequestException('Wrong or expired code. Check the message or ask for a new code.');
    }
    return this.publicStatus(link);
  }

  /**
   * The referral terms frozen on the link when it was sent (amount, version,
   * language and the full text), shown before the partner agrees. Only after
   * their code: the page shows nothing about them before that.
   */
  @Get('referral-registration/:token/terms')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async getTerms(@Param('token') token: string, @Query('requestId') requestId: string | undefined, @Req() req?: Request) {
    const link = await this.requireVerifiedLink(token, requestId, req);
    const terms = ((link.metadata ?? {}) as { terms?: { referralPayoutPaise?: number; version?: string; language?: string; termsHtml?: string; summaryHtml?: string; bodyHtml?: string } }).terms ?? {};
    const policy = await this.pricing.current();
    return {
      referralPayoutPaise: terms.referralPayoutPaise ?? policy.referralPayoutPaise,
      version: terms.version ?? null,
      language: publicLanguage(terms.language ?? null),
      termsHtml: terms.termsHtml ?? '',
      /** v1.0 (rev 176): "In short" first, the full text under "Read the full terms". */
      summaryHtml: terms.summaryHtml ?? null,
      bodyHtml: terms.bodyHtml ?? null,
      payoutDetailsCoolingHours: policy.payoutDetailsCoolingHours,
      activationFeePaise: policy.activationFeePaise,
    };
  }

  @Post('referral-registration/:token/selfie')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  @CheckLinkBeforeUpload('referral_registration', 'referral', 'A valid referral registration link is required')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async uploadSelfie(
    @Param('token') token: string,
    @UploadedFile() photo: { buffer: Buffer; mimetype: string } | undefined,
    @Body() body: { requestId?: string; captureSource?: string },
    @Req() req?: Request,
  ) {
    const link = await this.requireVerifiedLink(token, body.requestId, req);
    if (body.captureSource !== 'live_camera') throw new BadRequestException('A live camera capture is required; gallery uploads are refused');
    if (!photo?.buffer.length) throw new BadRequestException('A live camera image is required');
    // JPEG, PNG or WebP by the file's first bytes; the stored type is the one read from them.
    const contentType = detectSelfieImageType(photo.buffer);
    if (!contentType) throw new BadRequestException('The selfie must be a JPEG, PNG or WebP image');
    if (!(await this.consent.hasConsent('referral', link.subjectId, 'agreement_terms')) || !(await this.consent.hasConsent('referral', link.subjectId, 'call_recording'))) {
      throw new BadRequestException('Referral terms and call-recording consent are required before the selfie');
    }
    const referral = await this.prisma.referral.findUnique({ where: { id: link.subjectId } });
    if (!referral) throw new BadRequestException('Referral partner not found');
    const path = `referrals/${referral.id}/profile-photo`;
    const photoTakenAt = this.clock.now();
    await this.photos.put(path, photo.buffer, contentType);
    const updated = await this.prisma.referral.update({ where: { id: referral.id }, data: { photoStoragePath: path, photoTakenAt } });
    await this.audit.log({
      actorId: link.createdByStaffId ?? 'system',
      action: 'referral.photo_uploaded',
      entityType: 'referral',
      entityCode: referral.code,
      before: { photoStoragePath: referral.photoStoragePath, photoTakenAt: referral.photoTakenAt?.toISOString() ?? null },
      after: { photoStoragePath: path, photoTakenAt: photoTakenAt.toISOString() },
      changedFields: ['photoStoragePath', 'photoTakenAt'],
      reason: 'Referral partner uploaded a live camera capture through their registration link',
      city: referral.city,
    });
    return { referralId: updated.id, capturedAt: updated.photoTakenAt };
  }

  /**
   * Aadhaar, as on the job seeker's link: the page reads the Secure QR on the
   * partner's phone (camera or e-Aadhaar PDF) and sends only its text. UIDAI's
   * signature, 18+, the name and the phone link are checked in-house.
   */
  @Post('referral-registration/:token/aadhaar-qr')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async verifyAadhaarQr(@Param('token') token: string, @Body() body: { requestId?: string; qrText?: unknown }, @Req() req?: Request) {
    const link = await this.requireVerifiedLink(token, body?.requestId, req);
    await this.assertReadyForIdCheck(link.subjectId);
    const outcome = await this.aadhaarQr.checkReferral(link.subjectId, body.qrText, { channel: 'link' });
    return { ...outcome, nextStep: outcome.result === 'verified' ? 'upi' : 'id_check' };
  }

  /**
   * Another government ID (PAN, driving licence, voter ID), checked by the
   * Team Lead by eye (rev 154, no outside company): a live camera photo of the
   * card (no gallery, no file upload) and the number typed. Pending until the
   * Team Lead approves it in T-Verify; the UPI step waits for that.
   */
  @Post('referral-registration/:token/other-id')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  @CheckLinkBeforeUpload('referral_registration', 'referral', 'A valid referral registration link is required')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async submitOtherId(
    @Param('token') token: string,
    @UploadedFile() photo: { buffer: Buffer; mimetype: string } | undefined,
    @Body() body: { requestId?: string; idType?: unknown; idNumber?: unknown; captureSource?: unknown; captureNonce?: unknown },
    @Req() req?: Request,
  ) {
    const link = await this.requireVerifiedLink(token, body?.requestId, req);
    await this.assertReadyForIdCheck(link.subjectId);
    const outcome = await this.otherIds.submitForReferral(
      link.subjectId,
      { idType: body.idType, idNumber: body.idNumber, captureSource: body.captureSource, captureNonce: body.captureNonce, photo },
      { channel: 'link' },
    );
    return { ...outcome, nextStep: 'team_lead_check' };
  }

  /** The partner's page opens the camera for the photo of the ID card: a one-time token for that photo (2 minutes, one upload). */
  @Post('referral-registration/:token/other-id/capture-nonce')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async otherIdCaptureNonce(@Param('token') token: string, @Body() body: { requestId?: string }, @Req() req?: Request) {
    const link = await this.requireVerifiedLink(token, body?.requestId, req);
    await this.assertReadyForIdCheck(link.subjectId);
    return this.otherIds.issueCaptureNonce('referral', link.subjectId);
  }

  private async assertReadyForIdCheck(referralId: string) {
    if (!(await this.consent.hasConsent('referral', referralId, 'agreement_terms')) || !(await this.consent.hasConsent('referral', referralId, 'call_recording'))) {
      throw new BadRequestException('Referral terms and call-recording consent are required before ID verification');
    }
    if (!(await partnerIdCheckConsentId(this.prisma, referralId))) {
      throw new BadRequestException('The ID-check consent is required before ID verification');
    }
    const referral = await this.prisma.referral.findUnique({ where: { id: referralId } });
    if (!referral) throw new BadRequestException('Referral partner not found');
    if (!referral.photoStoragePath) throw new BadRequestException('Complete the live-camera selfie before the ID check');
    return referral;
  }

  @Post('referral-registration/:token/upi')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async submitUpi(
    @Param('token') token: string,
    @Body() body: { otpRequestId?: string; otpCode?: string; method?: 'upi' | 'bank'; upiId?: string; accountNumber?: string; ifsc?: string },
  ) {
    const link = await this.requireLink(token);
    const verification = await this.prisma.referralIdentityVerification.findFirst({
      where: { referralId: link.subjectId },
      orderBy: { createdAt: 'desc' },
    });
    await this.stops.assertNotStopped('referral', link.subjectId);
    if (!verification || verification.status !== 'verified' || verification.nameMatches !== true || verification.isAdult !== true) {
      throw new BadRequestException(
        verification?.status === 'pending' ? 'The Team Lead has not checked the ID yet. Open this link again once it is checked.' : 'A successful ID check is required before entering UPI details',
      );
    }
    if (!(await this.consent.hasConsent('referral', link.subjectId, 'agreement_terms')) || !(await this.consent.hasConsent('referral', link.subjectId, 'call_recording'))) {
      throw new BadRequestException('Referral terms and call-recording consent are required');
    }
    if (!body.otpRequestId) throw new BadRequestException('OTP to the registered mobile is required');
    // On the partner's own link the code they verified on opening it (still within its
    // lifetime) proves the number for the first details, the same as every other step;
    // a fresh code works too.
    // A change to details already given always needs a fresh code (and its waiting time).
    const hasDetails = (await this.prisma.payoutAccount.count({ where: { ownerType: 'referral', ownerId: link.subjectId, status: { not: 'superseded' } } })) > 0;
    const sessionVerified = !body.otpCode && !hasDetails && (await this.otp.isVerifiedForPage(body.otpRequestId, link.phone, token));
    if (!body.otpCode && !sessionVerified) throw new BadRequestException('OTP to the registered mobile is required');
    // Guide, referral partners: UPI ID preferred, bank account as the alternative. Both are
    // kept encrypted, shown masked, and revealed only to the CEO and Finance (logged).
    const method = body.method ?? 'upi';
    if (method !== 'upi' && method !== 'bank') throw new BadRequestException("method is 'upi' or 'bank'");
    return this.payouts.submitPayoutAccount({
      token,
      otpRequestId: body.otpRequestId,
      otpCode: body.otpCode ?? '',
      method,
      ...(method === 'upi' ? { upiId: body.upiId } : { accountNumber: body.accountNumber, ifsc: body.ifsc }),
    }, undefined, sessionVerified ? { otpVerifiedForPhone: link.phone! } : {});
  }

  @Get('referrals/:id/registration-status')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo', 'finance')
  // A Team Lead sees only their own team's partners (RbacGuard, own team).
  @RequirePermission('referral', 'read')
  async getRegistrationStatus(@Param('id') id: string) {
    return this.status(id);
  }

  private async status(referralId: string, registrationLinkExpiresAt?: Date) {
    const referral = await this.prisma.referral.findUnique({
      where: { id: referralId },
      include: { identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    if (!referral) throw new BadRequestException('Referral partner not found');
    const [terms, account] = await Promise.all([
      this.prisma.consent.findFirst({ where: { subjectType: 'referral', subjectId: referral.id, purpose: 'agreement_terms', granted: true, withdrawnAt: null }, select: { grantedAt: true } }),
      this.prisma.payoutAccount.findFirst({ where: { ownerType: 'referral', ownerId: referral.id, status: { not: 'superseded' } }, orderBy: { createdAt: 'desc' }, select: { status: true, nameMatches: true, createdAt: true } }),
    ]);
    const identity = referral.identityVerifications[0];
    const stopped = await this.stops.isStopped('referral', referral.id);
    const idState = stopped
      ? 'stuck'
      : identity?.status === 'verified' && identity.nameMatches === true && identity.isAdult === true
        ? 'done'
        : identity?.status === 'pending'
          ? 'in_progress'
          : identity
            ? 'stuck'
            : 'not_started';
    const idReason = stopped
      ? 'Under 18: registration stops (only a Manager or the CEO can lift it)'
      : identity?.status === 'pending'
        ? "Waiting for the Team Lead's ID check"
        : identity?.failureReason ?? (identity?.nameMatches !== true ? 'ID name did not match the referral profile' : identity?.isAdult !== true ? 'Adult status could not be confirmed' : null);
    const steps = {
      terms: { state: terms ? 'done' : 'not_started', time: terms?.grantedAt ?? null },
      // 29 Nov (browser test): a new partner showed "Selfie: Stuck" in the field app before he had opened
      // the link. Waiting for the terms is not stuck; the selfie simply hasn't started.
      selfie: { state: referral.photoStoragePath ? 'done' : 'not_started', time: referral.photoTakenAt },
      id: { state: idState, time: identity?.verifiedAt ?? identity?.createdAt ?? null, reason: idState === 'done' ? null : idReason },
      upi: { state: account?.status === 'verified' ? 'done' : account ? 'in_progress' : 'not_started', time: account?.createdAt ?? null, reason: account?.nameMatches === false ? 'UPI or bank account name did not match the verified identity' : null },
    };
    const currentStep = steps.terms.state !== 'done'
      ? 'terms'
      : steps.selfie.state !== 'done'
        ? 'selfie'
        : steps.id.state !== 'done'
          ? 'id_check'
          : steps.upi.state !== 'done'
            ? 'upi'
            : 'complete';
    return {
      referralId: referral.id,
      steps,
      currentStep,
      ...(registrationLinkExpiresAt ? { registrationLinkExpiresAt } : {}),
    };
  }

  /** The open status for the partner's own page: steps plus what each page needs (masked, no ID numbers). */
  private async publicStatus(link: Awaited<ReturnType<PublicLinkStoreService['findByToken']>>) {
    const [base, referral, identity, account, stopped] = await Promise.all([
      this.status(link.subjectId, link.expiresAt),
      this.prisma.referral.findUnique({ where: { id: link.subjectId }, select: { code: true, name: true, type: true, language: true } }),
      this.prisma.referralIdentityVerification.findFirst({ where: { referralId: link.subjectId }, orderBy: { createdAt: 'desc' }, select: { status: true, nameMatches: true, isAdult: true, failureReason: true } }),
      this.prisma.payoutAccount.findFirst({
        where: { ownerType: 'referral', ownerId: link.subjectId, status: { not: 'superseded' } },
        orderBy: { createdAt: 'desc' },
        select: { method: true, maskedValue: true, status: true, nameMatches: true },
      }),
      this.stops.isStopped('referral', link.subjectId),
    ]);
    if (!referral) throw new BadRequestException('Referral partner not found');
    // A lifted under-18 stop (isAdult false, no longer standing) needs a new ID check: 'failed'.
    const lastResult = stopped
      ? 'under_18'
      : !identity
        ? 'none'
        : identity.status === 'pending'
          ? 'pending'
          : identity.nameMatches === false
            ? 'name_mismatch'
            : identity.status === 'verified' && identity.isAdult === true
              ? 'verified'
              : identity.failureReason === ID_PHOTO_EXPIRED_REASON
                ? 'photo_expired'
                : 'failed';
    // Accepted an older version: "We've updated our terms" before anything else (rev 176).
    const legalStatus = base.currentStep !== 'terms' && this.legal ? await this.legal.status('referral', link.subjectId) : null;
    // Item 12 (3 Dec 2026): the partner's own printable copy of the terms, once agreed (signed link, 7 days).
    const acceptanceId = this.legal ? await this.legal.latestAcceptanceId('referral', link.subjectId, 'referral_terms') : null;
    return {
      ...base,
      termsCopyUrl: acceptanceId ? legalCopyLink(acceptanceId) : null,
      reconsent: legalStatus?.needsReconsent ? legalStatus : null,
      otpRequired: false,
      maskedPhone: this.maskPhone(link.phone ?? ''),
      language: publicLanguage(link.language ?? referral.language),
      firstName: shortNameOf(referral.name),
      referralCode: referral.code,
      partnerType: referral.type === 'business' ? 'business' : 'individual',
      idCheck: { lastResult, waitingForTeamLead: lastResult === 'pending' },
      stopped: stopped ? 'under_18' : null,
      payout: account
        ? { method: account.method, maskedValue: account.maskedValue, status: account.status, nameMatches: account.nameMatches }
        : null,
    };
  }

  private async requireLink(token: string) {
    const link = await this.links.findByToken(token, this.clock.now());
    if (link.purpose !== 'referral_registration' || link.subjectType !== 'referral' || !link.phone) throw new BadRequestException('A valid referral registration link is required');
    return link;
  }

  private async requireVerifiedLink(token: string, requestId?: string, req?: Request) {
    const link = await this.requireLink(token);
    const gated = await this.admit(link, req);
    if (gated) {
      if (!gated.open) throw this.pageGate!.closedError(gated);
      return link;
    }
    // AC-3: only a code sent from this link's own page (POST /consent/send-otp with this token).
    if (!(await this.otp.isVerifiedForPage(requestId, link.phone, token))) throw new BadRequestException('OTP to the registered mobile is required');
    return link;
  }

  /** NO_CODE_PROOF: the page gate's answer for a partner link; null (the code decides) with the setting off. */
  private async admit(link: { id: string; phone: string | null; subjectId: string }, req: Request | undefined) {
    if (!this.pageGate) return null;
    const answer = await this.pageGate.admit({ id: link.id, phone: link.phone, subjectType: 'referral', subjectId: link.subjectId }, 'partner', pageContextFrom(req));
    return answer.used ? answer : null;
  }

  private maskPhone(phone: string) {
    return `******${phone.replace(/\D/g, '').slice(-4)}`;
  }
}

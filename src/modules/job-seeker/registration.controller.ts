import { otpChannel } from '../../common/otp/otp.controller';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Optional,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { FileInterceptor } from '@nestjs/platform-express';
import { PublicLinkStoreService } from '../../common/public-link-store.service';
import { OtpService } from '../../common/otp/otp.service';
import { JobSeekerService } from './job-seeker.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { UpiCollectionService } from '../payment/upi-collection.service';
import { Request, Response as ExpressResponse } from 'express';
import { pageContextFrom, pageGateAnswerBody, PageGateAnswer, PageGateService, PageRequestContext } from '../../common/page-gate/page-gate.service';
import { Public } from '../../common/rbac/public.decorator';
import { publicPageLink, wantsHtml } from '../../common/public-pages';
import { RegistrationJourneyService } from './registration-journey.service';
import { PublicOtpLimiter } from '../../common/public-otp-limiter.service';
import { firstPaymentPaiseOf, linkAmountPaiseOf, registrationPaymentKindOf } from '../consent/first-payment';
import { forJobSeeker } from '../pay-links/for-person';
import { isPaymentLink, linkTakesPayment, publicLanguage, shortNameOf } from './registration-journey';
import { testModeFields } from '../../common/otp/otp-test-mode';
import { CheckLinkBeforeUpload } from '../../common/public-link-upload.guard';
import { AadhaarQrService } from '../aadhaar-qr/aadhaar-qr.service';
import { OtherIdService } from '../aadhaar-qr/other-id.service';
import { RegistrationStepsPolicy } from '../registration-steps/registration-steps.policy';
import { assertLinkMayAskPayment } from '../../common/customer-auth/app-payment';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';

const TOKEN_PAGE = 'token page: the job seeker, business or partner proves who they are with the link token';

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `******${digits.slice(-4)}`;
}

@Controller('registration')
export class RegistrationController {
  constructor(
    private readonly publicLinks: PublicLinkStoreService,
    private readonly otp: OtpService,
    private readonly jobSeekers: JobSeekerService,
    private readonly prisma: PrismaService,
    private readonly upi: UpiCollectionService,
    private readonly journey: RegistrationJourneyService,
    private readonly otpLimiter: PublicOtpLimiter,
    private readonly aadhaarQr: AadhaarQrService,
    private readonly otherIds: OtherIdService,
    @Optional() private readonly pageGate?: PageGateService,
    @Optional() private readonly steps?: RegistrationStepsPolicy,
    @Optional() private readonly switches?: RuntimeSwitchService,
  ) {}

  /** Owner, 21 Dec 2026: does THIS link still ask for the selfie and ID check? (No policy wired: yes, as before.) */
  private async selfieIdRequired(link: { metadata: unknown }): Promise<boolean> {
    return this.steps ? this.steps.requiredForLink(link.metadata) : true;
  }

  /**
   * May this request use the page? NO_CODE_PROOF=on: the page gate (secret link, his number proved, at most 2 browsers) decides
   * and the `requestId` the page sends is ignored. Off: his code, exactly as before.
   */
  private async pageOpen(link: { id: string; phone: string | null; subjectId: string }, token: string, requestId: string | undefined, ctx: PageRequestContext): Promise<PageGateAnswer> {
    const answer = this.pageGate
      ? await this.pageGate.admit({ id: link.id, phone: link.phone, subjectType: 'job_seeker', subjectId: link.subjectId }, 'link_page', ctx)
      : null;
    if (answer?.used) return answer;
    const open = await this.otp.isVerifiedForPage(requestId, link.phone, token);
    return { used: false, open, state: open ? 'open' : 'not_used' };
  }

  /** The step routes: open, or refused. Gate on and closed: 403 NUMBER_NOT_PROVED; off: the old "OTP ... is required". */
  private async requirePageOpen(link: { id: string; phone: string | null; subjectId: string }, token: string, requestId: string | undefined, req: Request | undefined, oldMessage = 'OTP to the registered mobile is required'): Promise<void> {
    const answer = await this.pageOpen(link, token, requestId, pageContextFrom(req));
    if (answer.open) return;
    if (answer.used && this.pageGate) throw this.pageGate.closedError(answer);
    throw new BadRequestException(oldMessage);
  }

  /**
   * Where the registration link stands (web page P00/P02r and every step after it).
   * Without a verified OTP to his own number it shows only the masked number and language.
   */
  @Get(':token/status')
  @Public(TOKEN_PAGE)
  async status(@Param('token') token: string, @Query('requestId') requestId?: string, @Req() req?: Request) {
    const link = await this.requireRegistrationLink(token);
    const answer = await this.pageOpen(link, token, requestId, pageContextFrom(req));
    const status = await this.journey.status(link.subjectId, answer.open, { paymentOnLink: linkTakesPayment(link.metadata), selfieIdRequired: await this.selfieIdRequired(link), amountPaise: firstPaymentPaiseOf(link.metadata) ?? undefined, paymentLink: isPaymentLink(link.metadata) });
    // Switch terms_two_part (on): the "Your payment" box of this link, once the page is open. Off: nothing is added.
    const yourPayment = answer.open ? await this.jobSeekers.yourPaymentField(registrationPaymentKindOf(link.metadata)) : {};
    // 30 Dec 2026: the numbers of the short box on the consent step.
    const inShort = answer.open ? await this.jobSeekers.inShortField(registrationPaymentKindOf(link.metadata), status) : {};
    // NO_CODE_PROOF: the page also learns the gate's state (open, send_hi, too_many_browsers) and any new pass.
    return answer.used ? Object.assign({}, status, yourPayment, inShort, { pageGate: pageGateAnswerBody(answer) }) : Object.assign({}, status, yourPayment, inShort);
  }

  /** He types the code sent to his own number (P00); the answer is where he stands. */
  @Post(':token/verify-otp')
  @Public(TOKEN_PAGE)
  async verifyOtp(@Param('token') token: string, @Body() body: { requestId?: string; code?: string }) {
    const link = await this.requireRegistrationLink(token);
    await this.verifyCode(body, link.phone!, token);
    const status = await this.journey.status(link.subjectId, true, { paymentOnLink: linkTakesPayment(link.metadata), selfieIdRequired: await this.selfieIdRequired(link), amountPaise: firstPaymentPaiseOf(link.metadata) ?? undefined, paymentLink: isPaymentLink(link.metadata) });
    const kind = registrationPaymentKindOf(link.metadata);
    return Object.assign({}, status, await this.jobSeekers.yourPaymentField(kind), await this.jobSeekers.inShortField(kind, status));
  }

  @Post(':token/selfie')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  @CheckLinkBeforeUpload('registration', 'job_seeker', 'A valid job seeker registration link is required')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async uploadSelfie(
    @Param('token') token: string,
    @UploadedFile() photo: { buffer: Buffer; mimetype: string } | undefined,
    @Body() body: { requestId?: string; captureSource?: string },
    @Req() req?: Request,
  ) {
    const link = await this.requireRegistrationLink(token);
    await this.requirePageOpen(link, token, body.requestId, req);
    if (body.captureSource !== 'live_camera') {
      throw new BadRequestException('A live camera capture is required; gallery uploads are refused');
    }
    if (!photo) throw new BadRequestException('A camera capture is required');
    return this.jobSeekers.uploadPhoto(link.subjectId, photo, 'system');
  }

  /**
   * Aadhaar (guide, 14 Nov): the page reads the Secure QR on his phone — the
   * camera, or his e-Aadhaar PDF opened in the browser — and sends only the
   * QR's text. No image of the card or the PDF ever comes here. UIDAI's
   * signature, 18+, the name and the phone link are checked here.
   */
  @Post(':token/aadhaar-qr')
  @Public(TOKEN_PAGE)
  async verifyAadhaarQr(@Param('token') token: string, @Body() body: { requestId?: string; qrText?: unknown }, @Req() req?: Request) {
    const link = await this.requireRegistrationLink(token);
    await this.requirePageOpen(link, token, body?.requestId, req);
    return this.aadhaarQr.checkJobSeeker(link.subjectId, body.qrText, { channel: 'link' });
  }

  /**
   * Another government ID (PAN, driving licence, voter ID) — always offered
   * (UIDAI: nobody may be refused for not using Aadhaar). Checked by the Team
   * Lead by eye (rev 154, no outside company, ₹0): a live camera photo of the
   * card (no gallery, no file upload) and the number typed. Pending until the
   * Team Lead approves it; terms and payment wait for that.
   */
  @Post(':token/other-id')
  @Public(TOKEN_PAGE)
  @CheckLinkBeforeUpload('registration', 'job_seeker', 'A valid job seeker registration link is required')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async submitOtherId(
    @Param('token') token: string,
    @UploadedFile() photo: { buffer: Buffer; mimetype: string } | undefined,
    @Body() body: { requestId?: string; idType?: unknown; idNumber?: unknown; captureSource?: unknown; captureNonce?: unknown },
    @Req() req?: Request,
  ) {
    const link = await this.requireRegistrationLink(token);
    await this.requirePageOpen(link, token, body?.requestId, req);
    return this.otherIds.submitForJobSeeker(
      link.subjectId,
      { idType: body.idType, idNumber: body.idNumber, captureSource: body.captureSource, captureNonce: body.captureNonce, photo },
      { channel: 'link' },
    );
  }

  /** The page opens the camera for the photo of the ID card: a one-time token for that photo (2 minutes, one upload). */
  @Post(':token/other-id/capture-nonce')
  @Public(TOKEN_PAGE)
  async otherIdCaptureNonce(@Param('token') token: string, @Body() body: { requestId?: string }, @Req() req?: Request) {
    const link = await this.requireRegistrationLink(token);
    await this.requirePageOpen(link, token, body?.requestId, req);
    return this.otherIds.issueCaptureNonce('job_seeker', link.subjectId);
  }

  @Get(':token/terms')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async getTerms(@Param('token') token: string, @Query('requestId') requestId: string, @Req() req?: Request) {
    const link = await this.requireRegistrationLink(token);
    await this.requirePageOpen(link, token, requestId, req);
    this.refuseRegistrationOnly(link);
    return this.jobSeekers.registrationTerms(link.subjectId, { selfieRequired: await this.selfieIdRequired(link), amountPaise: linkAmountPaiseOf(link.metadata) ?? undefined, paymentKind: registrationPaymentKindOf(link.metadata) });
  }

  @Post(':token/terms-and-payment')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async acceptTermsAndPay(
    @Param('token') token: string,
    @Body() body: { requestId?: string; acceptTerms?: boolean; language?: string },
    @Req() req?: Request,
  ) {
    const link = await this.requireRegistrationLink(token);
    // NO_CODE_PROOF: the open page gate and his number's proof on file (saved with the tick); off: his code, as before.
    const proof = this.pageGate
      ? await this.pageGate.proofForTick({ id: link.id, phone: link.phone, subjectType: 'job_seeker', subjectId: link.subjectId }, 'link_page', pageContextFrom(req))
      : null;
    if (!proof && !(await this.otp.isVerifiedForPage(body.requestId, link.phone, token))) {
      throw new BadRequestException('OTP to the registered mobile is required');
    }
    this.refuseRegistrationOnly(link);
    // Before the tick is saved: with paying in the app off, a link the app opened makes no request (staff links are not affected).
    await assertLinkMayAskPayment(link.metadata, this.switches);
    const issuedTo = (link.metadata as { issuedTo?: unknown } | null)?.issuedTo;
    return this.jobSeekers.acceptTermsAndCreatePayment(link.subjectId, body.acceptTerms, {
      language: body.language,
      otpRequestId: proof ? null : body.requestId,
      proof,
      method: typeof issuedTo === 'string' && issuedTo.startsWith('customer:') ? 'in_app' : 'sms_link',
      selfieRequired: await this.selfieIdRequired(link),
      amountPaise: linkAmountPaiseOf(link.metadata) ?? undefined,
      paymentKind: registrationPaymentKindOf(link.metadata),
    });
  }

  @Post(':token/payment-only-link')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async sendPaymentOnlyLink(
    @Param('token') token: string,
    @Body() body: { requestId?: string; phone?: string },
    @Req() req?: Request,
  ) {
    const link = await this.requireRegistrationLink(token);
    await this.requirePageOpen(link, token, body.requestId, req);
    this.refuseRegistrationOnly(link);
    await assertLinkMayAskPayment(link.metadata, this.switches);
    if (!body.phone) throw new BadRequestException('A payment contact number is required');
    return this.jobSeekers.createPaymentOnlyLink(link.subjectId, body.phone, 'system');
  }

  /** Before the payer's OTP (P02s): only the masked number the code goes to, the language and how long the link lasts. */
  @Get('payment/:token/info')
  @Public(TOKEN_PAGE)
  async paymentOnlyInfo(@Param('token') token: string) {
    const link = await this.requirePaymentLink(token);
    const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: link.subjectId }, select: { name: true, phone: true } });
    return { maskedPhone: maskPhone(link.phone!), language: publicLanguage(link.language), expiresAt: link.expiresAt, forPerson: forJobSeeker(seeker) };
  }

  @Post('payment/:token/send-otp')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async sendPaymentOnlyOtp(@Param('token') token: string, @Body('channel') channel?: unknown) {
    const link = await this.requirePaymentLink(token);
    await this.otpLimiter.claimSend(this.publicLinks.hashToken(token), link.phone!);
    // AC-3: a code bound to this payment link; staff-sent codes are never accepted on it.
    // "Send by SMS" (rev 211) after 30 seconds; otherwise WhatsApp first.
    const result = await this.otp.sendPublicPageOtp(link.phone!, token, otpChannel(channel));
    return { success: true, requestId: result.requestId, phone: maskPhone(link.phone!), resendAvailableAt: result.resendAvailableAt, ...testModeFields(result) };
  }

  /** The payer types the code; the answer is the payment page. */
  @Post('payment/:token/verify-otp')
  @Public(TOKEN_PAGE)
  async verifyPaymentOnlyOtp(@Param('token') token: string, @Body() body: { requestId?: string; code?: string }) {
    const link = await this.requirePaymentLink(token);
    await this.verifyCode(body, link.phone!, token);
    // Rev 211: the payer proved this number on the link — a refund of this ₹499 goes back to him.
    const payerMetadata = Object.assign({}, (link.metadata ?? {}) as Prisma.InputJsonObject, { payerVerifiedAt: new Date().toISOString() });
    await this.prisma.publicLink.update({ where: { id: link.id }, data: { metadata: payerMetadata } });
    return this.paymentOnlyDetails(link);
  }

  /** Old payment-only URL: a browser goes to the new page (P02s); an API client gets the details after the payer's OTP. */
  @Get('payment/:token')
  @Public(TOKEN_PAGE)
  async getPaymentOnlyPage(
    @Param('token') token: string,
    @Query('requestId') requestId: string,
    @Headers('accept') accept: string | undefined,
    @Res({ passthrough: true }) res: ExpressResponse,
  ) {
    if (wantsHtml(accept)) {
      res.redirect(302, publicPageLink('paymentOnly', token));
      return;
    }
    const link = await this.requirePaymentLink(token);
    if (!(await this.otp.isVerifiedForPage(requestId, link.phone, token))) {
      throw new BadRequestException('OTP to the payment contact number is required');
    }
    return this.paymentOnlyDetails(link);
  }

  private async paymentOnlyDetails(link: Awaited<ReturnType<PublicLinkStoreService['findByToken']>>) {
    const metadata = link.metadata as { paymentId?: unknown } | null;
    const paymentId = typeof metadata?.paymentId === 'string' ? metadata.paymentId : '';
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment || payment.jobSeekerId !== link.subjectId || payment.type !== 'activation' || payment.status !== 'pending' || !payment.upiReference) {
      throw new BadRequestException('This payment link is no longer available');
    }
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: link.subjectId },
      select: { name: true, code: true, phone: true },
    });
    if (!seeker) throw new BadRequestException('Job seeker not found');
    // The payer sees the ₹499 only while the ID gate still holds: getPaymentPage closes it otherwise (L-5).
    const paymentDetails = await this.upi.paymentPageFor(payment);
    return {
      forPerson: forJobSeeker(seeker),
      firstName: seeker.name.trim().split(/\s+/)[0] ?? seeker.name,
      displayName: shortNameOf(seeker.name),
      jobSeekerCode: seeker.code,
      amountPaise: payment.expectedAmountPaise,
      linkExpiresAt: link.expiresAt,
      language: publicLanguage(link.language),
      payment: paymentDetails,
    };
  }

  /** The code typed on this page: it must have been sent from this link's own page (AC-3). */
  private async verifyCode(body: { requestId?: string; code?: string }, phone: string, token: string) {
    if (!body?.requestId || !body.code || !/^\d{4,8}$/.test(body.code)) {
      throw new BadRequestException('Type the code from the SMS');
    }
    const ok = await this.otp.verifyOtp(body.requestId, body.code);
    if (!ok || !(await this.otp.isVerifiedForPage(body.requestId, phone, token))) {
      throw new BadRequestException('Wrong or expired code. Check the message or ask for a new code.');
    }
  }

  private async requireRegistrationLink(token: string) {
    const link = await this.publicLinks.findByToken(token);
    if (link.purpose !== 'registration' || link.subjectType !== 'job_seeker' || !link.phone) {
      throw new BadRequestException('A valid job seeker registration link is required');
    }
    return link;
  }

  /** Owner, 20 Dec 2026: a registration-only link never asks for money; the agent sends the payment link by hand. */
  private refuseRegistrationOnly(link: { metadata: unknown }): void {
    if (!linkTakesPayment(link.metadata)) {
      throw new BadRequestException('This link is for registration only. Your Laboura agent will send you the payment link when a job is found.');
    }
  }

  private async requirePaymentLink(token: string) {
    const link = await this.publicLinks.findByToken(token);
    if (link.purpose !== 'payment_only' || link.subjectType !== 'job_seeker' || !link.phone) {
      throw new BadRequestException('A valid payment-only link is required');
    }
    return link;
  }
}

import { Body, Controller, Get, HttpCode, Optional, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { Public } from '../../common/rbac/public.decorator';
import { CUSTOMER_API_PREFIX, CUSTOMER_LANGUAGES, CUSTOMER_SESSION_DAYS } from '../../common/customer-auth/customer-app.constants';
import { CurrentCustomer, CustomerRoute } from '../../common/customer-auth/customer-auth.decorators';
import { CustomerPrincipal } from '../../common/customer-auth/customer-auth.guard';
import { customerOtpTestModeEnabled } from '../../common/customer-auth/customer-otp-test-mode';
import { smsCodesAvailable } from '../../common/otp/sms-availability';
import { appPaymentsOn } from '../../common/customer-auth/app-payment';
import { appInterviewsOn } from '../../common/customer-auth/app-interviews';
import {
  APP_BLUE_TERMS_SWITCH, APP_BLURRED_PHOTOS_SWITCH, APP_CALLS_SWITCH, APP_JOBS_AND_PEOPLE_SWITCH, APP_PAY_TO_APPLY_SWITCH, APP_REQUESTS_SWITCH, APP_STAGED_PERMISSIONS_SWITCH,
} from '../../common/runtime-switch/runtime-switch.keys';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { CustomerSignInService } from './customer-sign-in.service';
import { PricingService } from '../pricing/pricing.service';
import { publicCompanyDetails } from '../legal/legal-document.service';
import { CustomerPinService } from './customer-pin.service';
import { AppInstallService, type AppInstallStep } from './app-install.service';
import { appCodeSignInOn, customerSignInMode, signupCodeOn } from '../../common/customer-auth/customer-signin-mode';
import { appleClientIds, googleClientIds } from './google-id-token.verifier';
import { requestContext } from './customer-request-context';
import { CustomerMapService } from './customer-map.service';
import { mapTiles, referralLeadsOpen, supportContact, workerLeftReportsOpen } from '../../common/customer-auth/customer-app.constants';

type Body_ = Record<string, unknown>;

/**
 * Customer sign-in routes (docs/customer-app-api.md §2, §3). The routes before
 * a token exists are public with their own OTP limits; the rest need a
 * customer token. Staff sign-in is src/common/auth and never shares a route.
 */
@Controller(CUSTOMER_API_PREFIX)
export class CustomerAuthController {
  constructor(
    private readonly signIn: CustomerSignInService,
    private readonly pin: CustomerPinService,
    @Optional() private readonly pricing?: PricingService,
    // Global in the app; absent in a test that builds only the sign-in module: the feature then reads as off.
    @Optional() private readonly switches?: RuntimeSwitchService,
    // Counts openings and how far a phone comes (CEO page "Laboura app"); absent in a test that builds the controller alone.
    @Optional() private readonly installs?: AppInstallService,
    // Which map the app draws; absent in a test that builds the controller alone.
    @Optional() private readonly maps?: CustomerMapService,
  ) {}

  private async on(key: string): Promise<boolean> {
    return (await this.switches?.isOn(key).catch(() => false)) ?? false;
  }

  /** The answer first, then the count: it never delays a sign-in and never fails one. */
  private async counted<T>(req: Request | undefined, step: AppInstallStep, answer: Promise<T>, extra?: (done: T) => { phone?: unknown; accountId?: string }): Promise<T> {
    const done = await answer;
    if (req) void this.installs?.record(requestContext(req), step, extra?.(done));
    return done;
  }

  @Get('config')
  @Public('Customer app start-up settings (Google client ids, languages, public company details); no personal data')
  async config(@Req() req?: Request) {
    // The app reads this each time it opens, before anything else.
    if (req) void this.installs?.record(requestContext(req), 'opened');
    const ids = googleClientIds();
    const on = Boolean(ids.android || ids.ios || ids.web);
    const apple = appleClientIds();
    return {
      googleClientIds: ids,
      googleSignIn: on,
      appleClientIds: apple,
      appleSignIn: Boolean(apple.ios || apple.web),
      /** "pin": mobile number + 4-digit PIN, no codes (CUSTOMER_SIGNIN_MODE=pin); "otp": codes on WhatsApp. */
      signInMode: customerSignInMode(),
      pinLength: 4,
      /** PIN sign-in: a WhatsApp code comes once before the PIN is set, and "Forgot PIN" works by code (CEO switch app_signup_code). */
      pinNeedsCode: await signupCodeOn(this.switches).catch(() => false),
      otpTestMode: customerOtpTestModeEnabled(),
      /** "Send by SMS" may be offered (false while SMS_PROVIDER_MODE=off: codes go on WhatsApp only). */
      smsCodes: smsCodesAvailable(),
      humanCheckProvider: process.env.HUMAN_CHECK_PROVIDER_MODE?.trim().toLowerCase() || 'mock',
      languages: CUSTOMER_LANGUAGES,
      otpResendSeconds: 30,
      otpMaxResends: 3,
      sessionDays: CUSTOMER_SESSION_DAYS,
      /** Referral partners' "Send a lead" form (CUSTOMER_REFERRAL_LEADS=on once the office picks leads up). */
      referralLeads: referralLeadsOpen(),
      /** Businesses' "a worker left" report (CUSTOMER_WORKER_LEFT_REPORTS=on once the office uses the reports). */
      workerLeftReports: workerLeftReportsOpen(),
      /** "Jobs for me", "People for my vacancy" and "Interested" (CEO switch app_jobs_and_people, off by default). */
      jobsAndPeople: (await this.switches?.isOn(APP_JOBS_AND_PEOPLE_SWITCH).catch(() => false)) ?? false,
      /** Paying by UPI in the app (CEO switch app_upi_payment, off by default): false = no payment request, no UPI link or QR. */
      appPayments: await appPaymentsOn(this.switches),
      /** Paid interviews: free matching, then the business pays, then the job seeker (docs/customer-app-api.md §26). */
      appInterviews: await appInterviewsOn(this.switches),
      /** The new app (§30): mobile number + WhatsApp code at every sign-in and for sensitive steps, no PIN. True in `otp` mode too. */
      codeSignIn: customerSignInMode() === 'otp' || (await appCodeSignInOn(this.switches)),
      /** The fee and the ID check come before an application; businesses get "People who applied" (§30.2). */
      payToApply: (await appInterviewsOn(this.switches)) && (await this.on(APP_PAY_TO_APPLY_SWITCH)),
      /** A blurred photo until the business pays (§30.3). */
      blurredPhotos: await this.on(APP_BLURRED_PHOTOS_SWITCH),
      /** Permissions one by one (§30.4). */
      stagedPermissions: await this.on(APP_STAGED_PERMISSIONS_SWITCH),
      /** The app's own legal texts (§30.5). */
      appTerms: await this.on(APP_BLUE_TERMS_SWITCH),
      /** "Call through Laboura" on a fixed interview (§30.6). */
      appCalls: (await appInterviewsOn(this.switches)) && (await this.on(APP_CALLS_SWITCH)),
      /** Complaints, money back and free times (§30.7). */
      appRequests: await this.on(APP_REQUESTS_SWITCH),
      /** The Contact page has a chat (docs/customer-app-api.md, "Contact"); an older server has none and the app shows Help only. */
      chat: true,
      /** Where the app's map pictures come from ({z}/{x}/{y}); MAP_TILES_URL changes it without a new app. */
      map: this.maps ? await this.maps.map() : { ...mapTiles(), google: false },
      /** The business sign-up can look for the shop on Google (POST /me/shop-search). */
      shopSearch: Boolean(process.env.GOOGLE_PLACES_API_KEY?.trim()),
      /** "Contact Laboura" (owner, 7 Dec 2026): SUPPORT_PHONE / SUPPORT_EMAIL, null when unset or not valid. */
      support: supportContact(),
      /**
       * 10 Dec 2026: the registered company and its Grievance Officer (Settings first, then the
       * COMPANY_* and GRIEVANCE_OFFICER_* settings), for Privacy, Help, receipts and "Paid to".
       */
      company: publicCompanyDetails(await this.pricing?.current().catch(() => null) ?? null),
    };
  }

  @Post('auth/otp/send')
  @HttpCode(200)
  @Public('Customer sign-in: sends an OTP; limited per phone, address and device (CustomerOtpLimiter)')
  sendOtp(@Body() body: Body_, @Req() req: Request) {
    return this.signIn.sendSignInOtp(body ?? {}, requestContext(req));
  }

  @Post('auth/otp/verify')
  @HttpCode(200)
  @Public('Customer sign-in: checks the OTP and opens a customer session (customer realm, never staff)')
  verifyOtp(@Body() body: Body_, @Req() req: Request) {
    return this.counted(req, 'signed_in', this.signIn.verifySignInOtp(body ?? {}, requestContext(req)), (done) => ({ accountId: done.account.id }));
  }

  @Post('auth/pin/start')
  @HttpCode(200)
  @Public('Customer PIN sign-in: says whether this number creates or enters a PIN; same limits as codes (CustomerOtpLimiter)')
  pinStart(@Body() body: Body_, @Req() req: Request) {
    return this.counted(req, 'number', this.pin.start(body ?? {}, requestContext(req)), () => ({ phone: body?.phone }));
  }

  @Post('auth/pin/set')
  @HttpCode(200)
  @Public('Customer PIN sign-in: a new number (or an open staff reset window) sets its 4-digit PIN and opens a session')
  pinSet(@Body() body: Body_, @Req() req: Request) {
    return this.counted(req, 'signed_in', this.pin.setPin(body ?? {}, requestContext(req)), (done) => ({ accountId: done.account.id }));
  }

  @Post('auth/pin/code/send')
  @HttpCode(200)
  @Public('Customer PIN sign-in: sends the code that proves the number before a PIN is set; same limits as codes (CustomerOtpLimiter)')
  pinCodeSend(@Body() body: Body_, @Req() req: Request) {
    return this.counted(req, 'code_sent', this.pin.sendCode(body ?? {}, requestContext(req)), () => ({ phone: body?.phone }));
  }

  @Post('auth/pin/code/check')
  @HttpCode(200)
  @Public('Customer PIN sign-in: checks that code; it opens no session, it only lets this phone set the PIN')
  pinCodeCheck(@Body() body: Body_, @Req() req: Request) {
    return this.counted(req, 'code_ok', this.pin.checkCode(body ?? {}, requestContext(req)), () => ({ phone: body?.phone }));
  }

  @Post('auth/pin/verify')
  @HttpCode(200)
  @Public('Customer PIN sign-in: number + PIN opens a session; wrong PINs lock the account (15 min, 1 h, 24 h)')
  pinVerify(@Body() body: Body_, @Req() req: Request) {
    return this.counted(req, 'signed_in', this.pin.signInWithPin(body ?? {}, requestContext(req)), (done) => ({ accountId: done.account.id }));
  }

  @Post('auth/google')
  @HttpCode(200)
  @Public('Customer sign-in with a Google ID token checked against Google keys and Laboura client ids')
  google(@Body() body: Body_, @Req() req: Request) {
    return this.signIn.signInWithGoogle(body ?? {}, requestContext(req));
  }

  @Post('auth/apple')
  @HttpCode(200)
  @Public('Customer sign-in with an Apple identity token checked against Apple keys and Laboura client ids; off until configured')
  apple(@Body() body: Body_, @Req() req: Request) {
    return this.signIn.signInWithApple(body ?? {}, requestContext(req));
  }

  @Post('auth/refresh')
  @HttpCode(200)
  @Public('Customer session renewal with a refresh token (hashed, rotated, reuse ends the session)')
  refresh(@Body() body: Body_, @Req() req: Request) {
    return this.signIn.refresh(body ?? {}, requestContext(req));
  }

  @Post('auth/phone/send')
  @HttpCode(200)
  @CustomerRoute()
  sendPhone(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_, @Req() req: Request) {
    return this.signIn.sendAddPhoneOtp(me.accountId, body ?? {}, requestContext(req));
  }

  @Post('auth/phone/verify')
  @HttpCode(200)
  @CustomerRoute()
  verifyPhone(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_, @Req() req: Request) {
    return this.signIn.verifyAddPhone(me.accountId, me.sessionId, body ?? {}, requestContext(req));
  }

  @Post('auth/sign-out')
  @HttpCode(204)
  @CustomerRoute()
  async signOut(@CurrentCustomer() me: CustomerPrincipal): Promise<void> {
    await this.signIn.signOut(me.sessionId);
  }

  @Post('auth/step-up/send')
  @HttpCode(200)
  @CustomerRoute()
  sendStepUp(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_, @Req() req: Request) {
    return this.signIn.sendStepUp(me.accountId, body ?? {}, requestContext(req));
  }

  @Post('auth/step-up/pin')
  @HttpCode(200)
  @CustomerRoute()
  stepUpPin(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_, @Req() req: Request) {
    return this.pin.stepUpWithPin(me.accountId, me.sessionId, body ?? {}, requestContext(req));
  }

  @Post('auth/step-up/verify')
  @HttpCode(200)
  @CustomerRoute()
  verifyStepUp(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_, @Req() req: Request) {
    return this.signIn.verifyStepUp(me.accountId, me.sessionId, body ?? {}, requestContext(req));
  }
}

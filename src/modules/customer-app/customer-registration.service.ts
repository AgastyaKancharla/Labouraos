import { PRODUCT_LANGUAGE } from '../../common/language/english-only';
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import {
  CUSTOMER_BUSINESS_ROLES,
  CUSTOMER_PROFILE_KINDS,
  CustomerProfileKind,
  HEARD_FROM_LABOURA_APP,
  VISIT_PURPOSE_BUSINESS_SIGNUP,
} from '../../common/customer-auth/customer-app.constants';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { mobileLookupValues, sameIndianMobile } from '../../common/phone/indian-mobile';
import { AuditService } from '../../common/audit/audit.service';
import { JobSeekerService } from '../job-seeker/job-seeker.service';
import { calculateAge } from '../job-seeker/job-seeker.validator';
import { BusinessService } from '../business/business.service';
import { ReferralService } from '../referral/referral.service';
import { PricingService } from '../pricing/pricing.service';
import { CreateJobSeekerDto } from '../job-seeker/dto/create-job-seeker.dto';
import { CreateBusinessDto } from '../business/dto/create-business.dto';
import { CreateReferralDto } from '../referral/dto/create-referral.dto';
import { CustomerAccountService } from '../customer-account/customer-account.service';
import { CustomerLinkingService } from '../customer-account/customer-linking.service';
import { customerPhoneProven, customerPhoneUsable, pinSignInOn } from '../../common/customer-auth/customer-signin-mode';
import { CustomerSignInService, RequestContext } from '../customer-account/customer-sign-in.service';
import { hashOf } from '../customer-account/customer-otp-limiter.service';
import { appInterviewsOn } from '../../common/customer-auth/app-interviews';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { CustomerRequestsService } from './customer-requests.service';
import { isHouseholdBusiness } from '../business/business-auto-check.service';

type Body = Record<string, unknown>;

const SIGNUP_SOURCES = ['store', 'referral_link', 'ad', 'organic', 'agent_link'] as const;

/** Fields of the agent's job seeker form the app may send (guide, "What is recorded"). */
const JOB_SEEKER_FIELDS = [
  'name', 'messageLanguage', 'bestTimeToCall', 'dateOfBirth', 'gender', 'locality', 'pincode', 'latitude',
  'longitude', 'travelDistanceKm', 'trades', 'availableFrom', 'lookingSince', 'minSalary', 'maxSalary',
  'salaryPeriod', 'shiftPreference', 'jobType', 'spokenLanguages',
] as const;

/** Fields of the agent's business form a business may send about itself (no visit, selfie or branches). */
const BUSINESS_FIELDS = [
  'name', 'legalName', 'ownerName', 'address', 'locality', 'contactPersonName', 'contactPersonRole',
  'contactWhatsAppPhone', 'contactLanguage', 'gstNumber', 'businessType', 'employeeCount', 'employeeCountBand',
  'yearsInOperationBand', 'yearsInOperation', 'hiringFrequency', 'openingTime', 'closingTime', 'workingDays',
  'shopNumber', 'street', 'landmark', 'pincode', 'licenceNumber', 'shopEstablishmentNumber', 'udyamNumber', 'pan',
  'fssaiNumber', 'noDocuments', 'businessTypeOther', 'billingName', 'billingAddress', 'billingEmail', 'latitude', 'longitude',
  'staffNeededRows', 'staffNeeded',
  // 25 Nov (rev 211): a home business and the Google Maps link proof (optional; docs/customer-app-api.md).
  'runsFromHome', 'mapsLink',
] as const;

const REFERRAL_FIELDS = [
  'name', 'type', 'whatsappPhone', 'language', 'individualRole', 'partnerBusinessType', 'partnerBusinessName',
  'locality', 'pincode', 'latitude', 'longitude',
] as const;

function pick(body: Body, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) if (body[field] !== undefined) out[field] = body[field];
  return out;
}

function validation(message: string, extra: Record<string, unknown> = {}): CustomerApiError {
  return new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, message, extra);
}

/**
 * The existing services answer in English with a 400 (or a 409 for "Already
 * registered"). The app gets the same message with a code it can act on.
 */
/**
 * Security INF-14: refused referral codes (unknown, paused, the partner's own)
 * one account may try in a rolling hour before it is told to wait. Counted in
 * CustomerOtpAttempt rows of kind `referral_code_refused`.
 */
export const REFERRAL_CODE_REFUSALS_PER_HOUR = 5;
export const REFERRAL_CODE_UNUSABLE_MESSAGE = 'This referral code cannot be used. You can register without it.';

/**
 * Security AC-6: the app never says that a GST or licence number is already on
 * another business (that told anyone whose number is registered with Laboura).
 * The sign-up is noted for the back office, which calls the person.
 */
export const BUSINESS_SIGNUP_NEEDS_HELP_MESSAGE = "We couldn't finish this sign-up in the app. Our team will call you to complete it.";

/**
 * 21 Dec 2026 (scenario test 6f): the number is already on a record the office made, which this app
 * account cannot open (PIN sign-in never connects one; or it is on another account). In place of
 * "Already registered — open it", which cannot be opened, the person is told this and a call-back
 * (topic `app_connect`) is asked for them. Nothing is connected without a check by Laboura.
 */
export const ALREADY_REGISTERED_CALL_BACK_MESSAGE = "This number is already registered with Laboura. We'll call you to connect it to the app.";
export const CALLBACK_TOPIC_APP_CONNECT = 'app_connect';
/** The note the call agent reads on the call task (no personal data, no record code). */
const APP_CONNECT_NOTES: Record<CustomerProfileKind, string> = {
  job_seeker: 'Already registered with us as a job seeker; wants to use the Laboura app on this number',
  business: 'Already registered with us as a business; wants to use the Laboura app on this number',
  referral: 'Already registered with us as a referral partner; wants to use the Laboura app on this number',
};

/** The 409 the existing create services answer when the mobile is already on a record of that kind. */
function isPhoneDuplicate(error: unknown, kind: CustomerProfileKind): boolean {
  if (!(error instanceof HttpException) || error.getStatus() !== HttpStatus.CONFLICT) return false;
  const response = error.getResponse();
  if (typeof response !== 'object' || !response) return false;
  const body = response as Record<string, unknown>;
  if (kind === 'job_seeker') return typeof body.existingJobSeekerCode === 'string';
  if (kind === 'referral') return typeof body.existingReferralCode === 'string';
  return typeof body.existingBusinessCode === 'string' && Array.isArray(body.matchedOn) && body.matchedOn.includes('phone');
}

const DOCUMENT_MATCH_TYPES = new Set(['gst_number', 'licence_number', 'shop_establishment_number', 'udyam_number', 'fssai_number', 'pan']);

function isDocumentDuplicate(error: unknown): boolean {
  if (!(error instanceof HttpException) || error.getStatus() !== HttpStatus.CONFLICT) return false;
  const response = error.getResponse();
  const matchedOn = typeof response === 'object' && response ? (response as { matchedOn?: unknown }).matchedOn : undefined;
  return Array.isArray(matchedOn) && matchedOn.some((type) => DOCUMENT_MATCH_TYPES.has(String(type)));
}

function asCustomerError(error: unknown): unknown {
  if (error instanceof CustomerApiError || !(error instanceof HttpException)) return error;
  const status = error.getStatus();
  const response = error.getResponse();
  const body = typeof response === 'string' ? { message: response } : (response as Record<string, unknown>);
  const message = Array.isArray(body.message) ? body.message.join('; ') : String(body.message ?? error.message);
  const extra: Record<string, unknown> = {};
  for (const key of ['field', 'legalMinimumPaise', 'matchedOn']) if (body[key] !== undefined) extra[key] = body[key];
  if (status === HttpStatus.CONFLICT) {
    return new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.VALIDATION, message, extra);
  }
  if (status === HttpStatus.BAD_REQUEST || status === HttpStatus.UNPROCESSABLE_ENTITY) {
    return new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, message, extra);
  }
  return error;
}

/**
 * Self-registration from the app (customer app proposal 2, 5; C2). Calls the
 * existing job seeker, business and referral services, so every rule of the
 * agent's forms applies: validation, duplicate check, 18+, OTP-verified
 * mobile, minimum wage on vacancies. The mobile is always the signed-in
 * account's verified mobile, never one sent in the body.
 */
@Injectable()
export class CustomerRegistrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly pricing: PricingService,
    private readonly jobSeekers: JobSeekerService,
    private readonly businesses: BusinessService,
    private readonly referrals: ReferralService,
    private readonly accounts: CustomerAccountService,
    private readonly linking: CustomerLinkingService,
    private readonly signIn: CustomerSignInService,
    private readonly audit: AuditService,
    private readonly requests: CustomerRequestsService,
    private readonly switches: RuntimeSwitchService,
  ) {}

  private async verifiedAccount(accountId: string) {
    const account = await this.prisma.customerAccount.findUniqueOrThrow({
      where: { id: accountId },
      select: { id: true, phone: true, phoneVerifiedAt: true, pinSetAt: true, language: true, status: true, contactMeConsent: true },
    });
    if (!account.phone || !customerPhoneUsable(account)) {
      throw new CustomerApiError(HttpStatus.FORBIDDEN, CUSTOMER_ERROR_CODES.PHONE_REQUIRED, 'Verify your mobile number first');
    }
    if (account.status === 'deletion_requested') {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.DELETION_PENDING, 'This account is being deleted');
    }
    return account as typeof account & { phone: string };
  }

  private async existingProfile(accountId: string, kind: CustomerProfileKind) {
    return this.prisma.customerProfile.findFirst({ where: { accountId, kind, status: 'active' }, select: { id: true } });
  }

  private profileExists(profileId: string): CustomerApiError {
    return new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.PROFILE_EXISTS, 'You already have this profile', { profileId });
  }

  // ─── Sign-up tracker (stage A and B only; the back office owns the rest) ──

  /** POST /me/signups: the role picker and "+ Add another". */
  async startSignup(accountId: string, body: Body) {
    const kind = body?.kind;
    if (typeof kind !== 'string' || !(CUSTOMER_PROFILE_KINDS as readonly string[]).includes(kind)) {
      throw validation('kind must be job_seeker, business or referral', { field: 'kind' });
    }
    const account = await this.verifiedAccount(accountId);
    const existing = await this.existingProfile(accountId, kind as CustomerProfileKind);
    if (existing) throw this.profileExists(existing.id);
    // A number proven by a code: a record the team made since then joins now, instead of "this number is with our team".
    if (pinSignInOn() && customerPhoneProven(account)) await this.linkExisting(accountId, account, kind as CustomerProfileKind);
    // A record the office made that this account cannot open: the sign-up starts with `withTeam: true` (main, 25 Dec 2026)
    // and the form gets the call-back answer at its end (21 Dec 2026).
    if (typeof body.contactMe === 'boolean') await this.accounts.setContactMe(accountId, body.contactMe);
    const { tracker, created } = await this.ensureTracker(accountId, kind as CustomerProfileKind, {
      source: typeof body.source === 'string' && (SIGNUP_SOURCES as readonly string[]).includes(body.source) ? body.source : null,
      sourceDetail: typeof body.sourceDetail === 'string' ? body.sourceDetail.trim().slice(0, 60) : null,
      referralCode: typeof body.referralCode === 'string' ? body.referralCode.trim().toUpperCase().slice(0, 20) : null,
      // No language: the app is English only (rev 193), so sign-up help goes by fair share, not a language.
      language: null,
    });
    const withTeam = pinSignInOn() && (await this.linking.teamHasRecord(kind as CustomerProfileKind, account.phone));
    return { created, body: { signupId: tracker.id, kind, stage: tracker.stage, withTeam } };
  }

  private async ensureTracker(
    accountId: string,
    kind: CustomerProfileKind,
    extra: { source?: string | null; sourceDetail?: string | null; referralCode?: string | null; language?: string | null } = {},
  ) {
    const open = await this.prisma.signupTracker.findFirst({
      where: { accountId, profileKind: kind, outcome: 'open' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, stage: true },
    });
    if (open) return { tracker: open, created: false };
    const account = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { contactMeConsent: true, language: true } });
    const now = this.clock.now();
    const tracker = await this.prisma.signupTracker.create({
      data: {
        accountId,
        profileKind: kind,
        stage: 'A',
        stageReachedAt: now,
        source: extra.source ?? null,
        sourceDetail: extra.sourceDetail ?? null,
        referralCode: extra.referralCode ?? null,
        language: extra.language === undefined ? null : extra.language,
        contactConsent: account.contactMeConsent,
        lastActivityAt: now,
        events: { create: { kind: 'stage', toStage: 'A', note: 'phone verified, role chosen in the app' } },
      },
      select: { id: true, stage: true },
    });
    return { tracker, created: true };
  }

  /** The record now exists: stage B, linked to it. */
  private async markRegistered(accountId: string, kind: CustomerProfileKind, subjectType: string, subjectId: string) {
    const { tracker } = await this.ensureTracker(accountId, kind);
    const now = this.clock.now();
    await this.prisma.signupTracker.update({
      where: { id: tracker.id },
      data: {
        subjectType,
        subjectId,
        ...(tracker.stage === 'A' ? { stage: 'B', stageReachedAt: now } : {}),
        lastActivityAt: now,
        events: tracker.stage === 'A' ? { create: { kind: 'stage', fromStage: 'A', toStage: 'B', note: 'details filled in the app' } } : undefined,
      },
    });
    return tracker.id;
  }

  private async newProfile(accountId: string, data: { kind: CustomerProfileKind; jobSeekerId?: string; businessId?: string; referralId?: string; role: string }) {
    const profile = await this.prisma.customerProfile.create({
      data: { accountId, linkedVia: 'self_registered', ...data },
      select: { id: true },
    });
    await this.prisma.customerAccount.update({ where: { id: accountId }, data: { lastProfileId: profile.id } });
    return profile.id;
  }

  /** An agent already made this record with my mobile: link it and say so. */
  /**
   * The registration code (purpose `register`), or in PIN sign-in nothing: the
   * record is made with phoneVerified=false (owner, 10 Dec 2026), unless a code
   * proved the account's number before its PIN was set (25 Dec 2026).
   */
  private async registrationPhoneCheck(accountId: string, otp: unknown, ctx: RequestContext): Promise<{ requestId: string | null; check: 'otp' | 'pin' }> {
    if (pinSignInOn()) return { requestId: null, check: 'pin' };
    const checked = await this.signIn.checkRegistrationOtp(accountId, otp, ctx);
    return { requestId: checked.requestId, check: 'otp' };
  }

  private async linkExisting(accountId: string, account: { phone: string; phoneVerifiedAt: Date | null }, kind: CustomerProfileKind): Promise<never | void> {
    // A PIN alone proves nothing about the number: records the office made are never joined (owner, 10 Dec 2026).
    if (!pinSignInOn() || customerPhoneProven(account)) await this.linking.linkByVerifiedPhone(accountId, account.phone);
    const linked = await this.existingProfile(accountId, kind);
    if (linked) throw this.profileExists(linked.id);
  }

  /**
   * The record of this kind the office made with this mobile, found the way the create services
   * look for a duplicate. Called after linkExisting, so it is one this account cannot open.
   */
  private async officeRecord(phone: string, kind: CustomerProfileKind): Promise<{ subjectType: string; subjectId: string; anonymised: boolean } | null> {
    const where = { phone: { in: mobileLookupValues(phone) } };
    const select = { id: true, anonymisedAt: true } as const;
    const row = kind === 'job_seeker'
      ? await this.prisma.jobSeeker.findFirst({ where, select })
      : kind === 'business'
        ? await this.prisma.business.findFirst({ where, select })
        : await this.prisma.referral.findFirst({ where, select });
    return row ? { subjectType: kind, subjectId: row.id, anonymised: Boolean(row.anonymisedAt) } : null;
  }

  private async refuseOfficeRecord(accountId: string, phone: string, kind: CustomerProfileKind): Promise<void> {
    if (await this.officeRecord(phone, kind)) throw await this.askConnectCallBack(accountId, phone, kind);
  }

  /**
   * "Already registered" for a record this account cannot open (21 Dec 2026): a call-back with topic
   * `app_connect` about that record (one open at a time; it does not stand in for a "Call me back"),
   * the open sign-up of that kind is closed (no "finish your sign-up" reminders), and the answer the
   * app shows. Connecting the record to the app is never done here: the number is not proven.
   */
  private async askConnectCallBack(accountId: string, phone: string, kind: CustomerProfileKind): Promise<CustomerApiError> {
    const now = this.clock.now();
    const open = await this.prisma.customerCallbackRequest.findFirst({
      where: { accountId, topic: CALLBACK_TOPIC_APP_CONNECT, status: { in: ['open', 'assigned'] } },
      select: { id: true },
    });
    if (!open) {
      const found = await this.officeRecord(phone, kind);
      const record = found && !found.anonymised ? found : null;
      const created = await this.prisma.customerCallbackRequest.create({
        data: {
          accountId,
          profileId: null,
          topic: CALLBACK_TOPIC_APP_CONNECT,
          note: APP_CONNECT_NOTES[kind],
          subjectType: record?.subjectType ?? null,
          subjectId: record?.subjectId ?? null,
        },
        select: { id: true },
      });
      await this.audit.log({
        actorId: `customer:${accountId}`, action: 'customer.app_connect_requested', entityType: 'customer_account', entityCode: accountId,
        after: { kind, callbackId: created.id, recordFound: Boolean(record) },
      });
    }
    const trackers = await this.prisma.signupTracker.findMany({ where: { accountId, profileKind: kind, outcome: 'open' }, select: { id: true } });
    for (const tracker of trackers) {
      await this.prisma.signupTracker.update({ where: { id: tracker.id }, data: { outcome: 'gave_up', nextActionAt: null, lastActivityAt: now } });
      await this.prisma.signupTrackerEvent.create({
        data: { trackerId: tracker.id, kind: 'closed', note: 'gave_up: already registered by our team; "Connect to app" call-back asked' },
      });
    }
    return new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.ALREADY_REGISTERED_CALL_BACK, ALREADY_REGISTERED_CALL_BACK_MESSAGE, { callBackRequested: true });
  }

  /**
   * INF-14: an unknown, paused or own code gets one and the same answer, and an
   * account that keeps trying codes is made to wait (no way to list partners).
   */
  private async resolveReferral(code: unknown, phone: string, accountId: string, ctx?: RequestContext): Promise<{ id: string; code: string } | null> {
    if (code === undefined || code === null || code === '') return null;
    const now = this.clock.now();
    const recentRefusals = await this.prisma.customerOtpAttempt.count({
      where: { kind: 'referral_code_refused', accountId, createdAt: { gte: new Date(now.getTime() - 60 * 60 * 1000) } },
    });
    if (recentRefusals >= REFERRAL_CODE_REFUSALS_PER_HOUR) {
      throw new CustomerApiError(HttpStatus.TOO_MANY_REQUESTS, CUSTOMER_ERROR_CODES.LIMIT_REACHED, 'Too many referral codes tried. Register without it, or try again in an hour.', { field: 'referralCode' });
    }
    const referral = typeof code === 'string' && code.trim() && code.trim().length <= 40
      ? await this.prisma.referral.findUnique({
        where: { code: code.trim().toUpperCase() },
        select: { id: true, code: true, phone: true, pausedAt: true, anonymisedAt: true },
      })
      : null;
    if (!referral || referral.anonymisedAt || referral.pausedAt || sameIndianMobile(referral.phone, phone)) {
      await this.prisma.customerOtpAttempt.create({
        data: { kind: 'referral_code_refused', accountId, ipHash: hashOf('ip', ctx?.ip ?? null), deviceHash: hashOf('device', ctx?.installationId ?? null), createdAt: now },
      });
      throw new CustomerApiError(HttpStatus.UNPROCESSABLE_ENTITY, CUSTOMER_ERROR_CODES.REFERRAL_UNUSABLE, REFERRAL_CODE_UNUSABLE_MESSAGE, { field: 'referralCode' });
    }
    return { id: referral.id, code: referral.code };
  }

  // ─── Age first ────────────────────────────────────────────────────────

  /** POST /me/register/age-check: under 18 stops here, before anything else is collected. Nothing stored. */
  async ageCheck(body: Body) {
    await this.assertAdult(body?.dateOfBirth);
    return { adult: true };
  }

  private async assertAdult(value: unknown): Promise<void> {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(new Date(`${value}T00:00:00.000Z`).getTime())) {
      throw validation('dateOfBirth must be a date (YYYY-MM-DD)', { field: 'dateOfBirth' });
    }
    const policy = await this.pricing.current();
    if (calculateAge(new Date(`${value}T00:00:00.000Z`), this.clock.now()) < policy.adultMinimumAge) {
      throw new CustomerApiError(HttpStatus.UNPROCESSABLE_ENTITY, CUSTOMER_ERROR_CODES.UNDER_18, `You must be ${policy.adultMinimumAge} or older to register`);
    }
  }

  // ─── Job seeker ───────────────────────────────────────────────────────

  async registerJobSeeker(accountId: string, body: Body, ctx: RequestContext) {
    // Age before any profile data is looked at (data law on minors).
    await this.assertAdult(body?.dateOfBirth);
    const account = await this.verifiedAccount(accountId);
    const existing = await this.existingProfile(accountId, 'job_seeker');
    if (existing) throw this.profileExists(existing.id);
    await this.linkExisting(accountId, account, 'job_seeker');
    await this.refuseOfficeRecord(accountId, account.phone, 'job_seeker');
    const referral = await this.resolveReferral(body.referralCode, account.phone, accountId, ctx);
    const otp = await this.registrationPhoneCheck(accountId, body.otp, ctx);
    const heardFrom = referral ? 'referral_partner' : HEARD_FROM_LABOURA_APP;
    const dto = {
      ...pick(body, JOB_SEEKER_FIELDS),
      phone: account.phone,
      ...(otp.requestId ? { otpRequestId: otp.requestId } : {}),
      heardFrom,
      ...(referral ? { referredById: referral.id } : {}),
    } as unknown as CreateJobSeekerDto;
    let created: { id: string; code: string; status: string };
    try {
      created = await this.jobSeekers.create(dto, `customer:${accountId}`, { selfRegisteredByAccountId: accountId, phoneCheck: otp.check, phoneProven: customerPhoneProven(account) });
    } catch (error) {
      if (isPhoneDuplicate(error, 'job_seeker')) throw await this.askConnectCallBack(accountId, account.phone, 'job_seeker');
      throw asCustomerError(error);
    }
    const profileId = await this.newProfile(accountId, { kind: 'job_seeker', jobSeekerId: created.id, role: 'self' });
    await this.markRegistered(accountId, 'job_seeker', 'job_seeker', created.id);
    return { profileId, kind: 'job_seeker', code: created.code, status: created.status, next: 'registration_link' };
  }

  // ─── Business (a lead) ────────────────────────────────────────────────

  async registerBusiness(accountId: string, body: Body, ctx: RequestContext) {
    const account = await this.verifiedAccount(accountId);
    const existing = await this.existingProfile(accountId, 'business');
    if (existing) throw this.profileExists(existing.id);
    await this.linkExisting(accountId, account, 'business');
    await this.refuseOfficeRecord(accountId, account.phone, 'business');
    if (body.businessType === 'household') {
      // Households are hidden in the app until the guide decides (C24).
      throw validation('Households cannot register in the app yet', { field: 'businessType' });
    }
    let visitPreferredAt: Date | null = null;
    if (body.visitPreferredAt !== undefined && body.visitPreferredAt !== null) {
      const at = typeof body.visitPreferredAt === 'string' ? new Date(body.visitPreferredAt) : new Date(NaN);
      if (!Number.isFinite(at.getTime()) || at.getTime() < this.clock.now().getTime()) {
        throw validation('visitPreferredAt must be a time in the future', { field: 'visitPreferredAt' });
      }
      visitPreferredAt = at;
    }
    const referralCode = typeof body.referralCode === 'string' && body.referralCode.trim() ? body.referralCode : null;
    if (referralCode) await this.resolveReferral(referralCode, account.phone, accountId, ctx);
    const otp = await this.registrationPhoneCheck(accountId, body.otp, ctx);
    const dto = {
      ...pick(body, BUSINESS_FIELDS),
      phone: account.phone,
      ...(otp.requestId ? { otpRequestId: otp.requestId } : {}),
      heardFrom: referralCode ? 'referral_partner' : HEARD_FROM_LABOURA_APP,
      contactLanguage: PRODUCT_LANGUAGE,
    } as unknown as CreateBusinessDto;
    // Owner, 26 Dec 2026: a business that signs up is in at once and its jobs are open; nobody at Laboura completes them first.
    const jobsOpenedByApp = await appInterviewsOn(this.switches);
    let created: { id: string; code: string; verificationStatus?: string | null };
    try {
      created = await this.businesses.create(dto, `customer:${accountId}`, { selfRegisteredByAccountId: accountId, phoneCheck: otp.check, phoneProven: customerPhoneProven(account), jobsOpenedByApp });
    } catch (error) {
      if (isDocumentDuplicate(error)) {
        // AC-6: a generic answer; the back office sees why on the sign-up and calls.
        const { tracker } = await this.ensureTracker(accountId, 'business');
        await this.prisma.signupTrackerEvent.create({
          data: { trackerId: tracker.id, kind: 'needs_help', note: 'GST or licence number already on another business: call the person' },
        });
        throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.VALIDATION, BUSINESS_SIGNUP_NEEDS_HELP_MESSAGE);
      }
      if (isPhoneDuplicate(error, 'business')) throw await this.askConnectCallBack(accountId, account.phone, 'business');
      throw asCustomerError(error);
    }
    if (typeof body.contactMe === 'boolean') await this.accounts.setContactMe(accountId, body.contactMe);
    const role = typeof body.contactPersonRole === 'string' && (CUSTOMER_BUSINESS_ROLES as readonly string[]).includes(body.contactPersonRole)
      ? body.contactPersonRole
      : 'supervisor';
    const profileId = await this.newProfile(accountId, { kind: 'business', businessId: created.id, role });
    const trackerId = await this.markRegistered(accountId, 'business', 'business', created.id);
    if (referralCode) {
      await this.prisma.signupTracker.update({ where: { id: trackerId }, data: { referralCode: referralCode.trim().toUpperCase() } });
    }
    // 25 Nov (rev 211, B5): only a household hiring help still needs the verification visit; the
    // request is made now, with the time the owner picked, and the back office assigns the field
    // agent. Every other business is checked automatically after it signs the agreement (owner
    // photos, proofs): no visit request unless that check fails and a Team Lead asks for one.
    if (isHouseholdBusiness(typeof body.businessType === 'string' ? body.businessType : null)) {
      await this.prisma.visitAssignment.create({
        data: {
          businessId: created.id,
          purpose: VISIT_PURPOSE_BUSINESS_SIGNUP,
          status: 'pending',
          requestedFor: visitPreferredAt,
          signupTrackerId: trackerId,
        },
      });
      await this.prisma.signupTrackerEvent.create({ data: { trackerId, kind: 'visit_request', note: 'business sign-up visit requested' } });
    }
    const answer = { profileId, kind: 'business', code: created.code, verificationStatus: created.verificationStatus ?? 'lead', next: 'agreement' };
    if (!jobsOpenedByApp) return answer;
    return { ...answer, vacancies: await this.requests.openSignupVacancies(accountId, profileId, dto.staffNeededRows ?? []) };
  }

  // ─── Referral partner ─────────────────────────────────────────────────

  async registerReferral(accountId: string, body: Body, ctx: RequestContext) {
    const account = await this.verifiedAccount(accountId);
    const existing = await this.existingProfile(accountId, 'referral');
    if (existing) throw this.profileExists(existing.id);
    await this.linkExisting(accountId, account, 'referral');
    await this.refuseOfficeRecord(accountId, account.phone, 'referral');
    const otp = await this.registrationPhoneCheck(accountId, body.otp, ctx);
    const dto = {
      ...pick(body, REFERRAL_FIELDS),
      phone: account.phone,
      ...(otp.requestId ? { otpRequestId: otp.requestId } : {}),
      heardFrom: HEARD_FROM_LABOURA_APP,
    } as unknown as CreateReferralDto;
    let created: { id: string; code: string };
    try {
      created = await this.referrals.create(dto, `customer:${accountId}`, { selfRegisteredByAccountId: accountId, phoneCheck: otp.check, phoneProven: customerPhoneProven(account) });
    } catch (error) {
      if (isPhoneDuplicate(error, 'referral')) throw await this.askConnectCallBack(accountId, account.phone, 'referral');
      throw asCustomerError(error);
    }
    const profileId = await this.newProfile(accountId, { kind: 'referral', referralId: created.id, role: 'self' });
    await this.markRegistered(accountId, 'referral', 'referral', created.id);
    return { profileId, kind: 'referral', code: created.code, next: 'registration_link' };
  }
}

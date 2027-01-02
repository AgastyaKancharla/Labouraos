import { renderTemplate } from '../message/whatsapp-templates';
import { whyNotSent } from '../message/link-not-sent';
import { RegistrationPaymentKind } from '../consent/first-payment';
import { assertOwnNumber, resolveTo } from '../pay-links/own-number';
import { paidInTotalFor } from '../../common/money/two-part-fee';
import type { TickProof } from '../../common/page-gate/page-gate.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { automaticHitsOn } from '../../common/runtime-switch/automatic-hits';
import { RegistrationStepsPolicy } from '../registration-steps/registration-steps.policy';
import { staffPartlyVerifiedOf } from '../aadhaar-qr/aadhaar-review';
import { SYSTEM_ACTOR_ID } from '../../common/audit/system-actor';
import { PRODUCT_LANGUAGE, productLanguage } from '../../common/language/english-only';
import { OwnTeam, peopleOwnedBy } from '../../common/rbac/own-team';
import { managerRecordWheres, managerSeesRecord } from '../../common/rbac/manager-scope';
import { assertNoOpenBanReview, assertNotBanned, BANNED_MESSAGE } from '../conduct/permanent-ban.check';
import { Prisma } from '@prisma/client';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { detectSelfieImageType } from '../../common/image-type';
import { isStoreReviewPhone, storeReviewName } from '../../common/otp/store-review-login';
import { JobSeekerShortNumbers, LegalDocumentService } from '../legal/legal-document.service';
import { LEGAL_DOCUMENT_VERSIONS } from '../legal/legal-documents';
import { PrismaService } from '../../common/prisma/prisma.service';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { parseIndianMobile } from '../../common/phone/indian-mobile';
import { decisionTime } from '../../common/time/decision-time';
import { IdService } from '../../common/id/id.service';
import { AuditService } from '../../common/audit/audit.service';
import { OtpService } from '../../common/otp/otp.service';
import { noCodeGateOn, numberCheckOff } from '../../common/number-proof/no-code-proof';
import { NumberProofService } from '../../common/number-proof/number-proof.service';
import { attachFormProof, formProofAnswer, phoneFromPrefill, resolveFormProof } from '../../common/number-proof/form-proof';
import type { FormProof } from '../../common/number-proof/form-proof';
import { clearDraftAfterSubmit, consumeDraftPhoneCheck, draftPhoneCheckHolds } from '../registration-draft/registration-draft.service';
import { CreateJobSeekerDto } from './dto/create-job-seeker.dto';
import {
  assertNoRawAadhaar,
  validateJobSeekerRegistration,
} from './job-seeker.validator';
import {
  refundGuaranteeDeadline,
  isWithinRefundGuarantee,
} from '../../common/money/money';
import { evaluateJobSeekerRefundEligibility } from './job-seeker-refund-eligibility';
import { loadJobSeekerRefundGuards } from './job-seeker-refund-guards';
import { alreadyExists, isDuplicatePayout, lockSubject } from '../../common/money/one-per-subject';
import { currentGuaranteeRefundWhere } from '../../common/money/current-guarantee-refund';

import { PaymentService } from '../payment/payment.service';
import { UpiCollectionService } from '../payment/upi-collection.service';
import { PricingService } from '../pricing/pricing.service';
import { ConsentService } from '../consent/consent.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { ApproveJobSeekerRefundDto } from './dto/approve-refund.dto';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { ReconsentRequiredException } from '../legal/legal-status';
import { PAID_WAITING_ID, REACTIVATABLE_STATUSES, isJobSeekerStatus } from './job-seeker.status';
import { assertRejectionOverride, findRefundRejection, refundLockKey } from '../refund/refund-rejection';
import { markJobSeekerRefunded } from './job-seeker-refunded';
import { validateJobSeekerAge } from './job-seeker.validator';
import { cityOfPincode, placeCoordinates } from '../../common/geo/pincode-place';
import { UpdateJobSeekerProfileDto } from './dto/update-job-seeker-profile.dto';
import {
  CreateJobSeekerTradeDto,
  UpdateJobSeekerTradeDto,
} from './dto/job-seeker-trade.dto';
import {
  CreateJobSeekerLanguageDto,
  UpdateJobSeekerLanguageDto,
} from './dto/job-seeker-language.dto';
import { normalizeHitReason } from './dto/record-hit.dto';
import { withCurrentJobSeekerFields } from './job-seeker-legacy-read';
import { EditPolicyService, EditActor } from '../../common/edit-policy/edit-policy.service';
import { AnonymisationService } from '../../common/anonymisation/anonymisation.service';
import { ConsentClock } from '../consent/consent-clock';
import { normalizeTradeName, tradeNameKey, TradeService } from '../trade/trade.service';
import {
  CANDIDATE_PHOTO_LINK_TTL_SECONDS,
  CANDIDATE_PHOTO_STORAGE,
  CandidatePhotoStorage,
} from './photo-storage';
import { IdCheckAccessService } from '../aadhaar-qr/id-check-access.service';
import { verifiedByUidai } from '../aadhaar-qr/id-check-photo.service';
import { maskedAadhaarReference } from '../aadhaar-qr/secure-qr.parser';
import { assertIdReadyForPayment } from './id-payment-gate';
import { JobSeekerFlowEvents } from './job-seeker-flow-events';
import {
  evaluateIdNotVerifiedRefund,
  ID_NOT_VERIFIED_REFUND_KIND,
  ID_NOT_VERIFIED_REFUND_LABEL,
  idCheckStateOf,
  loadForgedIdGuards,
  maskedPayerPhone,
  otherPayerLink,
} from './refund-id-not-verified';

/** Another ID waits for the Team Lead's check before terms and payment (rev 154). */
export { ID_WAITING_FOR_TEAM_LEAD } from './id-payment-gate';
import { PublicLinkStoreService } from '../../common/public-link-store.service';
import { MessagingService } from '../message/messaging.service';
import { sendPhoneChangedNotice } from '../../common/phone/phone-change-notice';
import { moveCustomerAccountWithRecord } from '../../common/customer-auth/customer-phone-follow';
import { publicPageLink } from '../../common/public-pages';
import { recordFullNumberSearch } from '../../common/phone/full-number-search';
import {
  mobileLookupValues,
  optionalIndianMobile,
  requireIndianMobile,
  sameIndianMobile,
} from '../../common/phone/indian-mobile';
import { loadStandingWithdrawals } from '../consent/consent-withdrawal-state';
import { normalisePreferredAreas } from './preferred-areas';
import { cleanPreferredAreaKm } from '../vacancy/travel-distance';
import { normaliseJobNeeds } from './job-needs';

const ALLOWED_JOB_SEEKER_UPDATE_FIELDS = new Set([
  'name',
  'phone',
  'minSalary',
  'maxSalary',
  'preferredCallWindowStart',
  'preferredCallWindowEnd',
  'city',
  'dateOfBirth',
  'gender',
  'whatsappPhone',
  'locality',
  'pincode',
  'latitude',
  'longitude',
  'travelDistanceKm',
  'preferredLocalities',
  'preferredAreaKm',
  'anywhereInCity',
  'jobNeeds',
  'willingToRelocate',
  'needsAccommodation',
  'salaryPeriod',
  'availableFrom',
  'lookingSince',
  'shiftPreference',
  'jobType',
  'currentlyWorking',
  'lastEmployer',
  'lastRole',
  'lastSalaryPaise',
  'educationLevel',
  'certificates',
  'drivingLicenceType',
  'ownVehicle',
  'hasSmartphone',
  'keySkills',
  'qualification',
  'currentSalaryPaise',
  // Not pausedAt (security AC-1): pausing follows a consent withdrawal, never a plain edit.
  // Not policeVerified or cvStoragePath (security L5): a verification result and a storage
  // path are never typed in by staff (a path could point anonymisation at another file).
]);

/** Security L5: refused by name instead of silently dropped. */
const NEVER_EDITED_JOB_SEEKER_FIELDS = ['policeVerified', 'cvStoragePath'];

/** Who pays through a payment-only link (design CA08e "Who is it?"). Never personal data beyond the relation. */
export const PAYMENT_PAYER_RELATIONS = ['brother', 'sister', 'parent', 'spouse', 'friend', 'other'] as const;

const PHOTO_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

@Injectable()
export class JobSeekerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idService: IdService,
    private readonly auditService: AuditService,
    private readonly otpService: OtpService,
    private readonly paymentService: PaymentService,
    private readonly pricingService: PricingService,
    private readonly upiCollectionService: UpiCollectionService,
    private readonly editPolicyService: EditPolicyService,
    private readonly anonymisationService: AnonymisationService,
    private readonly tradeService: TradeService,
    @Optional() private readonly consentService?: ConsentService,
    @Optional() private readonly reviewFlagService?: ReviewFlagService,
    @Optional() private readonly consentClock?: ConsentClock,
    @Optional() @Inject(CANDIDATE_PHOTO_STORAGE) private readonly photoStorage?: CandidatePhotoStorage,
    @Optional() private readonly publicLinks?: PublicLinkStoreService,
    @Optional() private readonly messagingService?: MessagingService,
    // Required (no @Optional): the re-consent guard never fails open.
    private readonly legalDocuments?: LegalDocumentService,
    @Optional() private readonly flowEvents?: JobSeekerFlowEvents,
    // Number proof instead of a code (NO_CODE_PROOF); when absent (hand-built specs) it is made from the database service.
    @Optional() private readonly numberProof?: NumberProofService,
    /** Owner, 21 Dec 2026: call-centre links ask only for consent while the switch is off. */
    @Optional() private readonly registrationSteps?: RegistrationStepsPolicy,
    /** Owner, 26 Dec 2026: the switch `automatic_hits` (paused when absent or off). */
    @Optional() private readonly runtimeSwitches?: RuntimeSwitchService,
  ) {}

  private async getPolicy() {
    return this.pricingService.current();
  }

  /** Before payment only (frozen once paid). Also used by the app's "Edit my details" (6 Dec 2026). */
  async recalculateGuaranteeFloor(
    jobSeekerId: string,
    actorId: string,
  ): Promise<{ guaranteeFloorPaise: number | null } | null> {
    const policy = await this.getPolicy();
    const change = await this.prisma.$transaction(async (tx) => {
      const seeker = await tx.jobSeeker.findUnique({
        where: { id: jobSeekerId },
        include: { trades: true },
      });
      if (!seeker || seeker.paymentReceivedAt) return null;
      const primaryTrade = seeker.trades.find((trade) => trade.isPrimary);
      if (!primaryTrade) return null;
      const listedTrade = await tx.trade.findUnique({
        where: { nameKey: tradeNameKey(primaryTrade.trade) },
        select: { active: true, salaryMaxPaise: true },
      });
      const monthlyMinimum = seeker.salaryPeriod === 'daily'
        ? seeker.minSalary * policy.salaryDaysPerMonth
        : seeker.minSalary;
      if (!Number.isSafeInteger(monthlyMinimum)) {
        throw new BadRequestException('Monthly salary conversion exceeds the supported integer range');
      }
      const floor = listedTrade?.active
        ? Math.min(monthlyMinimum, listedTrade.salaryMaxPaise)
        : null;
      if (floor === seeker.guaranteeFloorPaise) return null;
      const updated = await tx.jobSeeker.updateMany({
        where: { id: seeker.id, paymentReceivedAt: null },
        data: { guaranteeFloorPaise: floor },
      });
      if (updated.count !== 1) return null;
      return {
        code: seeker.code,
        city: seeker.city,
        beforePaise: seeker.guaranteeFloorPaise,
        afterPaise: floor,
      };
    });
    if (!change) return null;
    await this.auditService.log({
      actorId,
      action: 'job_seeker.guarantee_floor_recalculated',
      entityType: 'job_seeker',
      entityCode: change.code,
      before: { guaranteeFloorPaise: change.beforePaise },
      after: { guaranteeFloorPaise: change.afterPaise },
      changedFields: ['guaranteeFloorPaise'],
      city: change.city,
    });
    return { guaranteeFloorPaise: change.afterPaise };
  }

  /**
   * ANTI-FRAUD NOTE: Candidate onboarding already carries mobile-number OTP verification,
   * which is the control that makes field-agent candidate capture safe.
   * Do not remove or weaken it, and do not add a bypass for field agents.
   */
  async create(dtoIn: CreateJobSeekerDto, actorId: string, options: { selfRegisteredByAccountId?: string; phoneCheck?: 'otp' | 'pin'; phoneProven?: boolean; registeredForStaffId?: string | null } = {}) {
    // A form opened from a call carries the server's 30-minute reference instead of the number (NO_CODE_PROOF, agent forms only).
    const withPhone: CreateJobSeekerDto = noCodeGateOn('agent_form') && !options.selfRegisteredByAccountId && !dtoIn.phone && dtoIn.phonePrefillRef
      ? { ...dtoIn, phone: phoneFromPrefill(dtoIn.phonePrefillRef, actorId) }
      : dtoIn;
    // Owner, 19 Dec 2026 ("remove the set pin completely"): the forms send no map pin; the position is the area's centre,
    // else the PIN code's (every Karnataka PIN code), else none (he is then matched once a position is added).
    // A point that was sent is kept as it is (the validator refuses an impossible one); only a missing one (or 0, 0) is filled.
    const sentPoint = typeof withPhone.latitude === 'number' && typeof withPhone.longitude === 'number' && !(withPhone.latitude === 0 && withPhone.longitude === 0);
    const located = sentPoint ? null : await placeCoordinates(this.prisma, {
      locality: typeof withPhone.locality === 'string' ? withPhone.locality : null,
      pincode: typeof withPhone.pincode === 'string' ? withPhone.pincode : null,
    });
    const dto: CreateJobSeekerDto = sentPoint
      ? withPhone
      : { ...withPhone, latitude: located?.latitude ?? null, longitude: located?.longitude ?? null };
    // PIN sign-in (owner, 10 Dec 2026): only the customer app's own sign-up, number not checked by a code.
    const byPin = options.phoneCheck === 'pin' && Boolean(options.selfRegisteredByAccountId);
    assertNoRawAadhaar(dto);
    // Customer app self-registration: same checks and OTP, no registering agent.
    const staffActorId = options.selfRegisteredByAccountId ? null : actorId;
    // Owner, 21 Dec 2026: a senior's registration is the picked agent's (scorecard credit and follow-up); the audit keeps who typed it.
    const registrarId = options.selfRegisteredByAccountId ? null : (options.registeredForStaffId ?? actorId);
    const auditActorId = options.selfRegisteredByAccountId ? `customer:${options.selfRegisteredByAccountId}` : actorId;
    const policy = await this.getPolicy();
    const now = this.consentClock?.now();
    if (!now) throw new Error('ConsentClock is not configured');
    // NO_CODE_PROOF, gate agent_form (owner, 13 Dec 2026): an agent's form carries the number proof, not a code.
    const byProof = !byPin && !options.selfRegisteredByAccountId && noCodeGateOn('agent_form');
    const form = validateJobSeekerRegistration(
      dto,
      policy.adultMinimumAge,
      now,
      { otpRequired: !byPin && !byProof, staffForm: !options.selfRegisteredByAccountId },
    );
    const phone = form.phone;
    // The WhatsApp number the link goes to when it is not the main phone (kept only with number proof; as before otherwise).
    const whatsappPhone = byProof ? (optionalIndianMobile(dto.whatsappPhone, 'whatsappPhone') ?? null) : null;

    // 21 Nov (rev 204): a resumed call-agent draft whose mobile was checked by OTP keeps that check
    // ("draft:job_seeker", the caller's own draft, the same number, used once).
    const viaDraft = !byPin && !byProof && await draftPhoneCheckHolds(this.prisma, actorId, dto.otpRequestId, 'job_seeker', phone);
    // With number proof the server finds the proof again here (their Hi, or the agent's own answered call); nothing from the screen is trusted.
    const proofFound: FormProof | null = byProof
      ? await resolveFormProof(this.proofService(), { staffId: actorId, phone, whatsappPhone, proofMethod: dto.proofMethod, now })
      : null;
    const isVerified = byPin || viaDraft || proofFound !== null || (byProof && numberCheckOff()) || (await this.otpService.isVerified(dto.otpRequestId ?? '', phone));
    if (!isVerified) {
      throw new BadRequestException('Mobile number must pass OTP verification before registration');
    }

    if (dto.referredById && dto.heardFrom !== 'referral_partner') {
      throw new BadRequestException('referredById can only be used when heardFrom is referral_partner');
    }
    if (dto.heardFrom === 'referral_partner' && dto.referredById) {
      const referral = await this.prisma.referral.findUnique({
        where: { id: dto.referredById },
      });
      if (!referral) {
        throw new BadRequestException(`Referral partner with id '${dto.referredById}' does not exist`);
      }
      if (sameIndianMobile(referral.phone, phone)) {
        throw new BadRequestException('A referral partner cannot refer themselves');
      }
      if (referral.pausedAt) {
        // Guide, Referral partners: a paused partner's new referrals are refused.
        throw new BadRequestException(
          `Referral partner ${referral.code} is paused by the CEO and cannot take new referrals. Register this person without the partner, or ask the CEO.`,
        );
      }
    }

    const existing = await this.prisma.jobSeeker.findFirst({
      where: { phone: { in: mobileLookupValues(phone) } },
    });
    if (existing) {
      // Guide (Forms): a number already registered shows "Already registered — open it"
      // instead of creating a second record, so the answer names the existing record.
      // Security L1: the 409 tells a staff member the number is ours: a full-number search (audited, 30 an hour).
      if (!options.selfRegisteredByAccountId) {
        await recordFullNumberSearch(this.prisma, this.auditService, { id: actorId }, 'job_seeker_create', phone);
      }
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: 'Already registered — open it. A job seeker with this mobile number already exists',
        existingJobSeekerCode: existing.code,
      });
    }
    // Owner, 21 Dec 2026: up to 3 preferred work areas, checked against our Area list before anything is saved.
    const preferredLocalities = await normalisePreferredAreas(this.prisma, dto.preferredLocalities);
    const code = await this.idService.generateCode('job_seeker');

    const primaryTrade = form.trades[0];
    const managedTrade = await this.prisma.trade.findUnique({
      where: { nameKey: tradeNameKey(primaryTrade.trade) },
      select: { active: true, salaryMinPaise: true, salaryMaxPaise: true },
    });
    const salaryDaysPerMonth = policy.salaryDaysPerMonth;
    const monthlyMinimum = dto.salaryPeriod === 'daily'
      ? dto.minSalary * salaryDaysPerMonth
      : dto.minSalary;
    if (!Number.isSafeInteger(monthlyMinimum)) {
      throw new BadRequestException('Monthly salary conversion exceeds the supported integer range');
    }
    const tradeSalaryRange = managedTrade?.active ? {
      minSalaryPaise: managedTrade.salaryMinPaise,
      maxSalaryPaise: managedTrade.salaryMaxPaise,
    } : null;
    // Owner, 28 Dec 2026: until a new trade has a market salary, a staff registration's floor is the person's own
    // minimum, so the payment links can go. A listed trade the CEO switched off still waits.
    const guaranteeFloorPaise = tradeSalaryRange
      ? Math.min(monthlyMinimum, tradeSalaryRange.maxSalaryPaise)
      : options.selfRegisteredByAccountId || managedTrade ? null : monthlyMinimum;
    const warnings = tradeSalaryRange && monthlyMinimum > tradeSalaryRange.maxSalaryPaise
      ? ['salary_above_market'] as const
      : [] as const;

    /**
     * RATIONALE FOR AGENT ATTRIBUTION (Phase 6.7 Task 1):
     * registeredByStaffId records which staff member onboarded this candidate.
     * These columns are what make per-agent measurement possible at all, and they
     * are what makes the §4 anti-fraud controls investigable — a geofence flag or
     * a duplicate-selfie detection is only actionable if the record names who created it.
     * They are NOT for pay: agents are salaried, there is no commission.
     */
    const status = 'lead';
    // D11 (rev 176): a permanently banned phone cannot register again.
    await assertNotBanned(this.prisma, { phone });

    const otpConsumed = byPin || proofFound !== null || (byProof && numberCheckOff())
      ? true
      : viaDraft
      ? await consumeDraftPhoneCheck(this.prisma, actorId, 'job_seeker', phone)
      : await this.otpService.consumeVerified(dto.otpRequestId ?? '', phone);
    if (!otpConsumed) {
      throw new BadRequestException('This verified OTP request has already been used or expired');
    }

    const jobSeeker = await this.prisma.$transaction(async (tx) => {
      const created = await tx.jobSeeker.create({
        data: {
          code,
          name: isStoreReviewPhone(phone) ? storeReviewName(form.name) : form.name,
          storeReview: isStoreReviewPhone(phone),
          phone,
          // NUMBER_CHECK=off: the number was typed, never checked, so it is not marked verified (review, 17 Dec 2026).
          phoneVerified: (!byPin || options.phoneProven === true) && !(byProof && numberCheckOff()),
          whatsappPhone,
          minSalary: dto.minSalary,
          maxSalary: dto.maxSalary ?? dto.minSalary,
          preferredCallWindowStart: form.preferredCallWindowStart,
          preferredCallWindowEnd: form.preferredCallWindowEnd,
          city: dto.city ?? cityOfPincode(dto.pincode) ?? 'Bengaluru',
          status,
          dateOfBirth: form.dateOfBirth,
          // English only (rev 193): every message to him is in English.
          messageLanguage: PRODUCT_LANGUAGE,
          heardFrom: dto.heardFrom || null,
          gender: dto.gender?.trim() || null,
          locality: dto.locality.trim(),
          pincode: dto.pincode?.trim() || null,
          latitude: dto.latitude ?? null,
          longitude: dto.longitude ?? null,
          travelDistanceKm: dto.travelDistanceKm ?? null,
          preferredLocalities,
          availableFrom: form.availableFrom,
          lookingSince: form.lookingSince,
          salaryPeriod: dto.salaryPeriod,
          shiftPreference: dto.shiftPreference || null,
          jobType: dto.jobType || null,
          jobNeeds: form.wantedExtras,
          // The office's own "needs a place to stay", read by staff matching.
          needsAccommodation: form.wantedExtras.includes('accommodation') ? true : undefined,
          guaranteeFloorPaise,
          referredById: dto.referredById ?? null,
          registeredByStaffId: registrarId,
        },
      });

      for (const [index, trade] of form.trades.entries()) {
        await tx.jobSeekerTrade.create({
          data: {
            jobSeekerId: created.id,
            trade: normalizeTradeName(trade.trade),
            yearsExperience: trade.yearsExperience,
            isPrimary: index === 0,
          },
        });
        await this.tradeService.recordSuggestion(tx, trade.trade, registrarId, 'job_seeker', created.id);
      }
      await tx.jobSeekerLanguage.createMany({
        data: form.spokenLanguages.map((language) => ({
          jobSeekerId: created.id,
          language,
          speaks: true,
          reads: false,
          writes: false,
        })),
      });

      await recordStatusChange(tx, {
        subjectType: 'job_seeker',
        subjectId: created.id,
        fromStatus: null,
        toStatus: status,
        changedByStaffId: staffActorId,
      });

      const createdWithRelations = await tx.jobSeeker.findUniqueOrThrow({
        where: { id: created.id },
        include: { trades: true, identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 } },
      });
      return withCurrentJobSeekerFields(createdWithRelations);
    });

    // The proof is linked to the new record; their Hi chat in the WhatsApp inbox follows the record and the saving agent.
    if (proofFound) await attachFormProof(this.proofService(), proofFound, { subjectType: 'job_seeker', subjectId: jobSeeker.id }, actorId);

    await this.auditService.log({
      actorId: auditActorId,
      action: 'job_seeker.create',
      entityType: 'job_seeker',
      entityCode: code,
      after: {
        created: true,
        status: 'lead',
        ...(proofFound ? { numberProofMethod: proofFound.proof.method } : {}),
        ...(options.registeredForStaffId ? { registeredForStaffId: options.registeredForStaffId } : {}),
      },
      changedFields: [
        'name', 'phone', 'messageLanguage', 'bestTimeToCall', 'dateOfBirth', 'gender', 'heardFrom',
        'locality', 'pincode', 'latitude', 'longitude', 'travelDistanceKm', 'trades', 'availableFrom',
        'lookingSince', 'salaryRange', 'salaryPeriod', 'shiftPreference', 'jobType', 'spokenLanguages',
        'referredById', 'guaranteeFloorPaise',
      ],
      city: jobSeeker.city,
    });
    // 21 Nov (rev 204): the agent's unfinished job seeker form is done.
    if (!options.selfRegisteredByAccountId) await clearDraftAfterSubmit(this.prisma, actorId, 'job_seeker');

    return {
      ...jobSeeker,
      warnings: [...warnings],
      ...(tradeSalaryRange ? { salaryRange: tradeSalaryRange } : {}),
      ...(proofFound ? { numberProof: formProofAnswer(proofFound) } : {}),
    };
  }

  /** The number-proof service (injected; a hand-built spec gets one made from the database service). */
  private proofService(): NumberProofService {
    return this.numberProof ?? new NumberProofService(this.prisma, this.auditService);
  }

  /**
   * The job seeker list. A Team Lead sees only the job seekers their own team
   * registered (themselves and the agents who report to them) — the role
   * table's "own team" (M3). `limit`/`offset` page the list when given.
   */
  async findAll(actor?: { id: string; role: string }, page: { limit?: number; offset?: number } = {}) {
    const where: Prisma.JobSeekerWhereInput = {};
    if (actor?.role === 'team_lead') {
      // The same team every Team Lead check uses (OwnTeam).
      // Registered by the team or assigned to it by the Team Lead (peopleOwnedBy, rev 194).
      Object.assign(where, peopleOwnedBy(await new OwnTeam(this.prisma).memberIds(actor.id)));
    } else if (actor?.role === 'manager') {
      // His reporting tree's job seekers and those with no owner yet (AGENTS.md §7, rev 182).
      Object.assign(where, (await managerRecordWheres(this.prisma, actor.id)).seeker);
    }
    const take = page.limit !== undefined ? Math.min(Math.max(Math.trunc(page.limit), 1), 500) : undefined;
    const skip = page.offset !== undefined ? Math.max(Math.trunc(page.offset), 0) : undefined;
    const seekers = await this.prisma.jobSeeker.findMany({
      where,
      include: {
        trades: true,
        identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
      ...(take !== undefined ? { take } : {}),
      ...(skip !== undefined ? { skip } : {}),
    });
    return seekers.map(withCurrentJobSeekerFields);
  }

  async findById(id: string, now: Date = new Date()) {
    let jobSeeker = await this.prisma.jobSeeker.findUnique({
      where: { id },
      include: {
        referredBy: true,
        payments: true,
        contactAttempts: { orderBy: { attemptedAt: 'desc' } },
        hits: { orderBy: { recordedAt: 'desc' } },
        trades: true,
        identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!jobSeeker) {
      jobSeeker = await this.prisma.jobSeeker.findUnique({
        where: { code: id },
        include: {
          referredBy: true,
          payments: true,
          contactAttempts: { orderBy: { attemptedAt: 'desc' } },
          hits: { orderBy: { recordedAt: 'desc' } },
          trades: true,
          identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
      });
    }
    if (!jobSeeker) {
      throw new NotFoundException(`Job seeker '${id}' not found`);
    }

    const policy = await this.getPolicy();
    // Rev 211: the 30 days run from guaranteeStartsAt (paid AND ID passed), never from the payment alone.
    const deadline = jobSeeker.guaranteeStartsAt
      ? refundGuaranteeDeadline(jobSeeker.guaranteeStartsAt, policy.jobSeekerGuaranteeDays)
      : null;
    const isWithinGuarantee = jobSeeker.guaranteeStartsAt
      ? isWithinRefundGuarantee(jobSeeker.guaranteeStartsAt, now, jobSeeker.status, false, policy.jobSeekerGuaranteeDays)
      : false;

    return {
      ...withCurrentJobSeekerFields(jobSeeker),
      refundGuaranteeDeadline: deadline,
      isWithinRefundGuarantee: isWithinGuarantee,
    };
  }

  async createActivationPayment(jobSeekerId: string, actorId?: string, channel?: 'whatsapp' | 'sms', amountPaise?: number, recipientPhone?: string, noSend = false) {
    void actorId;
    const jobSeeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
    });
    if (!jobSeeker) {
      throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    }
    // D11 (rev 176): a permanently banned job seeker never pays to come back.
    if (jobSeeker.status === 'banned') throw new ForbiddenException(BANNED_MESSAGE);

    if (jobSeeker.status === 'active') {
      throw new BadRequestException('Job seeker is already active');
    }
    // Rev 211: paid, waiting for the ID check — nothing more to pay.
    if (jobSeeker.status === PAID_WAITING_ID) {
      throw new BadRequestException('Job seeker has already paid; only the ID check is left');
    }
    await this.assertTermsCurrent(jobSeeker.id);

    if (jobSeeker.status === 'deactivated' || jobSeeker.status === 'refunded') {
      throw new BadRequestException(
        `Job seeker is ${jobSeeker.status}. Use /job-seekers/:id/reactivate to reactivate`,
      );
    }

    const policy = await this.getPolicy();
    // The same rule as his own link (rev 211): payment comes before the ID check; only an under-18
    // stop (typed date of birth, or a signed Aadhaar QR) refuses it.
    await this.assertIdReadyForPayment(jobSeeker, policy.adultMinimumAge);

    const upiRequest = await this.upiCollectionService.createRequest({
      type: 'activation',
      subjectType: 'job_seeker',
      subjectId: jobSeeker.id,
      // Owner, 22 Dec 2026: the Rs 99 link asks for Rs 99; every other link asks for the registration fee.
      amountPaise: amountPaise ?? policy.activationFeePaise,
      city: jobSeeker.city,
      jobSeekerId: jobSeeker.id,
      notifySubjectType: 'job_seeker',
      notifySubjectId: jobSeeker.id,
      notifyChannel: channel,
      ...(recipientPhone ? { notifyRecipientPhone: recipientPhone } : {}),
      ...(noSend ? { noSend: true } : {}),
    });
    if (noSend && actorId) {
      await this.auditService.log({
        actorId, action: 'job_seeker.link_copied', entityType: 'job_seeker', entityCode: jobSeeker.code,
        after: { kind: 'resend_payment', paymentCode: upiRequest.paymentCode }, reason: 'Copy link to paste in the chat', city: jobSeeker.city,
      });
    }
    return {
      ...(noSend ? { link: upiRequest.paymentLink, text: upiRequest.text } : {}),
      sentBy: upiRequest.sentBy ?? null,
      ...(upiRequest.reason ? { reason: upiRequest.reason } : {}),
      paymentId: upiRequest.paymentId,
      paymentCode: upiRequest.paymentCode,
      paymentLink: upiRequest.paymentLink,
      upiReference: upiRequest.upiReference,
      upiUri: upiRequest.upiUri,
      gatewayReference: null,
      amount: upiRequest.amountPaise,
      amountPaise: upiRequest.amountPaise,
      status: upiRequest.status,
    };
  }

  /** "Resend payment" for the first payment or the full fee (28 Dec 2026), to a number saved on his record. */
  async resendPayment(jobSeekerId: string, kind: 'first' | 'full', actorId?: string, channel?: 'whatsapp' | 'sms', to?: unknown, noSend = false) {
    const policy = await this.getPolicy();
    const recipient = await resolveTo(this.prisma, 'job_seeker', jobSeekerId, to);
    return this.createActivationPayment(jobSeekerId, actorId, channel, kind === 'first' ? policy.firstPaymentPaise : policy.activationFeePaise, recipient, noSend);
  }

  /** Review H3: no ₹499 request while he must accept the updated terms (RECONSENT_REQUIRED). */
  private async assertTermsCurrent(jobSeekerId: string) {
    // H2 (rev 181): a possible match with a banned person — his ₹499 waits for a Manager or the CEO.
    await assertNoOpenBanReview(this.prisma, 'job_seeker', jobSeekerId);
    if (!this.legalDocuments) throw new Error('LegalDocumentService is required for the re-consent guard');
    const status = await this.legalDocuments.status('job_seeker', jobSeekerId);
    if (status.needsReconsent) throw new ReconsentRequiredException(status);
  }

  /** The one ID gate before any ₹499 activation request (Fable final re-check, L-5; see id-payment-gate.ts). */
  async assertIdReadyForPayment(jobSeeker: { id: string; dateOfBirth: Date | null }, adultMinimumAge?: number) {
    const minimumAge = adultMinimumAge ?? (await this.getPolicy()).adultMinimumAge;
    await assertIdReadyForPayment(this.prisma, jobSeeker, minimumAge, this.consentClock?.now() ?? new Date());
  }

  /**
   * The registration link's payment step (Phase 20 Task 5): the exact terms he agrees to before paying —
   * trade, distance, shift and the salary floor. Refused until consent and selfie are done (rev 211: the
   * ID check comes after the payment), under 18, and while his only trade is an unlisted Other (no floor yet).
   */
  async registrationTerms(jobSeekerId: string, options: { selfieRequired?: boolean; amountPaise?: number; paymentKind?: RegistrationPaymentKind } = {}) {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
      include: { trades: true },
    });
    if (!seeker) throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    const policy = await this.getPolicy();
    if (!this.consentService || !(await this.consentService.hasAllRequired('job_seeker', seeker.id))) {
      throw new BadRequestException('Consent comes first: finish the consent step');
    }
    // Owner, 21 Dec 2026: a call-centre link asks only for consent (switch registration_selfie_id off).
    if (options.selfieRequired !== false && !seeker.photoStoragePath) throw new BadRequestException('Take the selfie first');
    await this.assertIdReadyForPayment(seeker, policy.adultMinimumAge);
    if (seeker.guaranteeFloorPaise === null) {
      throw new BadRequestException('Waiting for the new trade to be added in the Command Center');
    }
    const primary = seeker.trades.find((trade) => trade.isPrimary) ?? seeker.trades[0];
    return {
      jobSeekerCode: seeker.code,
      trade: primary?.trade ?? null,
      travelDistanceKm: seeker.travelDistanceKm,
      locality: seeker.locality ?? null,
      shiftPreference: seeker.shiftPreference,
      jobType: seeker.jobType ?? null,
      guaranteeFloorPaise: seeker.guaranteeFloorPaise,
      guaranteeDays: policy.jobSeekerGuaranteeDays,
      amountPaise: options.amountPaise ?? policy.activationFeePaise,
      termsAcceptedAt: seeker.termsAcceptedAt,
      /** Job seeker terms version shown with these numbers (rev 176) and the one he accepted, if any. */
      termsVersion: LEGAL_DOCUMENT_VERSIONS.job_seeker_terms,
      termsAcceptedVersion: seeker.termsAcceptedVersion ?? null,
      // Switch terms_two_part (on): the "Your payment" box for the link he opened. Off: no key, the answer is as before.
      ...(await this.yourPaymentField(options.paymentKind)),
    };
  }

  /** Switch terms_two_part: the "Your payment" box of a link kind as `{ yourPayment }`, or nothing while the switch is off. */
  async yourPaymentField(kind: RegistrationPaymentKind | undefined): Promise<{ yourPayment?: { title: string; lines: string[] } }> {
    if (!kind || !this.legalDocuments) return {};
    const rendered = await this.legalDocuments.render('job_seeker_terms', productLanguage(undefined), {}, undefined, { payment: kind });
    return rendered.box ? { yourPayment: rendered.box } : {};
  }

  /**
   * 30 Dec 2026: the numbers of the short box at the top of the consent page, for this link's kind. Only while he is on the consent
   * step. Display only: it is not part of the terms, their hash or what is recorded.
   */
  async inShortField(kind: RegistrationPaymentKind, status: object): Promise<{ inShort?: JobSeekerShortNumbers & { kind: RegistrationPaymentKind } }> {
    if (!this.legalDocuments || (status as { currentStep?: unknown }).currentStep !== 'consent') return {};
    return { inShort: { kind, ...(await this.legalDocuments.jobSeekerShortNumbers()) } };
  }

  /** He ticks to agree to the terms shown; the ₹499 payment request is then created (or the open one returned). */
  async acceptTermsAndCreatePayment(
    jobSeekerId: string,
    acceptTerms: unknown,
    options: { language?: string; otpRequestId?: string | null; method?: string; proof?: TickProof | null; selfieRequired?: boolean; amountPaise?: number; paymentKind?: RegistrationPaymentKind } = {},
  ) {
    if (acceptTerms !== true) throw new BadRequestException('Tick to agree to the terms before paying');
    await this.assertTermsCurrent(jobSeekerId);
    const terms = await this.registrationTerms(jobSeekerId, { selfieRequired: options.selfieRequired, amountPaise: options.amountPaise, paymentKind: options.paymentKind });
    const now = this.consentClock?.now() ?? new Date();
    // Terms versioning (rev 176): the version, language and sha256 of the exact text shown. A guarantee
    // already paid keeps the version it was paid under, so nothing changes once the ₹499 is in; coming
    // back after deactivation, closing or a refund is a fresh guarantee, so the current version is recorded.
    const language = productLanguage(options.language);
    // Switch terms_two_part (on): the "Your payment" box of the link he is paying on goes into the saved text, so the proof shows the amount.
    const rendered = this.legalDocuments ? await this.legalDocuments.render('job_seeker_terms', language, {}, undefined, { ...(options.paymentKind ? { payment: options.paymentKind } : {}), app: options.method === 'in_app' }) : null;
    const changed = await this.prisma.jobSeeker.updateMany({
      where: { id: jobSeekerId, OR: [{ paymentReceivedAt: null }, { status: { in: [...REACTIVATABLE_STATUSES] } }] },
      data: {
        termsAcceptedAt: now,
        termsAcceptedFloorPaise: terms.guaranteeFloorPaise,
        ...(rendered ? { termsAcceptedVersion: rendered.version, termsAcceptedLanguage: language, termsAcceptedHash: rendered.hash } : {}),
      },
    });
    const seeker = await this.prisma.jobSeeker.findUniqueOrThrow({ where: { id: jobSeekerId } });
    if (rendered && changed.count === 1 && this.legalDocuments) {
      await this.legalDocuments.recordAcceptance({
        subjectType: 'job_seeker', subjectId: jobSeekerId, rendered, context: 'payment_terms',
        method: options.method ?? 'sms_link', otpRequestId: options.otpRequestId ?? null,
        proof: options.proof ?? null,
        purposes: ['guarantee_terms'], acceptedAt: now,
      });
    }
    await this.auditService.log({
      actorId: 'system',
      action: 'job_seeker.terms_accepted',
      entityType: 'job_seeker',
      entityCode: seeker.code,
      after: {
        termsAcceptedAt: now.toISOString(), guaranteeFloorPaise: terms.guaranteeFloorPaise,
        termsVersion: rendered?.version ?? null, termsLanguage: rendered ? language : null, termsHash: rendered?.hash ?? null,
        ...(rendered?.box ? { paymentBox: rendered.box.lines } : {}),
      },
      changedFields: ['termsAcceptedAt', 'termsAcceptedFloorPaise', 'termsAcceptedVersion', 'termsAcceptedLanguage', 'termsAcceptedHash'],
      city: seeker.city,
    });
    const payment = await this.createActivationPayment(jobSeekerId, undefined, undefined, options.amountPaise);
    return { terms: { ...terms, termsAcceptedAt: now }, payment };
  }

  async reactivate(jobSeekerId: string, actorId: string) {
    const jobSeeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
    });
    if (!jobSeeker) {
      throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    }
    // D11 (rev 176): a permanently banned job seeker never pays to come back.
    if (jobSeeker.status === 'banned') throw new ForbiddenException(BANNED_MESSAGE);

    // Deactivated after 3 hits, closed after finding a job on his own, or refunded: he
    // comes back by paying ₹499 again, which resets the hits and starts a fresh 30-day
    // guarantee (Master Guide; the win-back list asks refunded people to register again).
    if (!REACTIVATABLE_STATUSES.includes(jobSeeker.status)) {
      throw new BadRequestException(
        `Job seeker must be deactivated, closed or refunded to be reactivated. Current status: '${jobSeeker.status}'`,
      );
    }

    await this.assertTermsCurrent(jobSeeker.id);
    const policy = await this.getPolicy();
    // Coming back is another ₹499 payment: the same ID gate as the first one (Fable final re-check, L-5).
    await this.assertIdReadyForPayment(jobSeeker, policy.adultMinimumAge);

    const upiRequest = await this.upiCollectionService.createRequest({
      type: 'activation',
      subjectType: 'job_seeker',
      subjectId: jobSeeker.id,
      amountPaise: policy.activationFeePaise,
      city: jobSeeker.city,
      jobSeekerId: jobSeeker.id,
      notifySubjectType: 'job_seeker',
      notifySubjectId: jobSeeker.id,
      reactivation: true,
    });

    await this.auditService.log({
      actorId,
      action: 'job_seeker.reactivation_initiated',
      entityType: 'job_seeker',
      entityCode: jobSeeker.code,
      after: {
        paymentId: upiRequest.paymentId,
        paymentCode: upiRequest.paymentCode,
        amount: upiRequest.amountPaise,
        reactivation: true,
      },
      city: jobSeeker.city,
    });

    return {
      paymentId: upiRequest.paymentId,
      paymentCode: upiRequest.paymentCode,
      paymentLink: upiRequest.paymentLink,
      upiReference: upiRequest.upiReference,
      upiUri: upiRequest.upiUri,
      gatewayReference: null,
      amount: upiRequest.amountPaise,
      amountPaise: upiRequest.amountPaise,
      status: upiRequest.status,
      reactivation: true,
    };
  }

  async recordHit(
    jobSeekerId: string,
    rawReason: string,
    note?: string,
    actorId?: string,
    actorRole?: string,
    meta?: { interviewId?: string; callRecordId?: string },
  ) {
    const validReasons = [
      'no_pickup',
      'offer_declined',
      'offer_no_reply',
      'interview_no_show',
      'offer_rejected',
    ];
    if (!validReasons.includes(rawReason)) {
      throw new BadRequestException(
        `Invalid hit reason '${rawReason}'. Allowed reasons: no_pickup, offer_declined, offer_no_reply, interview_no_show`,
      );
    }
    const reason = normalizeHitReason(rawReason);

    // Owner, 26 Dec 2026: the automatic hit rule is paused (switch `automatic_hits`). The callers that record a hit by
    // themselves (no-pickup sweep, no-show, declined offer, no reply) check the switch before they call this. Owner, 28 Dec
    // 2026: the switch gates only those system hits; a staff member's third hit forfeits whether it is on or off.
    const automaticHitsAreOn = await automaticHitsOn(this.runtimeSwitches);

    let resolvedRole = actorRole;
    if (!resolvedRole && actorId && actorId !== 'system') {
      const actorStaff = await this.prisma.staff.findUnique({
        where: { id: actorId },
        select: { role: true },
      });
      resolvedRole = actorStaff?.role;
    }

    // "Not picked up" comes only from the phone system (Master Guide): the automated
    // sweep records it from call-webhook and messaging attempts. No staff role can.
    const isHumanActor = Boolean(actorId && actorId !== 'system');
    if (isHumanActor && reason === 'no_pickup') {
      const refusalMessage =
        "'Not picked up' hits come only from the phone system and the automated sweep. Staff may record only 'offer_declined' (or 'offer_rejected'), 'offer_no_reply' or 'interview_no_show' hits.";

      const jobSeeker = await this.prisma.jobSeeker.findUnique({
        where: { id: jobSeekerId },
        select: { code: true, city: true, hitCount: true, status: true },
      });
      if (!jobSeeker) {
        throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
      }

      if (actorId && actorId !== 'system') {
        await this.auditService.log({
          action: 'job_seeker.hit_refused',
          entityType: 'job_seeker',
          entityCode: jobSeeker.code,
          actorId,
          city: jobSeeker.city,
          before: {
            hitCount: jobSeeker.hitCount,
            status: jobSeeker.status,
          },
          after: {
            refusalReason: 'UNAUTHORIZED_HIT_REASON_FOR_ROLE',
            attemptedReason: reason,
            role: resolvedRole,
            allowedReasons: ['offer_declined', 'offer_rejected', 'offer_no_reply', 'interview_no_show'],
            message: refusalMessage,
          },
        });
      }

      throw new ForbiddenException(refusalMessage);
    }

    return await this.prisma.$transaction(async (tx) => {
      const jobSeeker = await tx.jobSeeker.findUnique({
        where: { id: jobSeekerId },
      });
      if (!jobSeeker) {
        throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
      }

      if (jobSeeker.status === 'deactivated') {
        throw new BadRequestException('Job seeker is already deactivated');
      }
      // Rev 211: "Paid, waiting for ID" — no matching, no offers, no hits until the ID check passes.
      if (jobSeeker.status === PAID_WAITING_ID) {
        throw new BadRequestException('He is paid and waiting for the ID check: no hits until his 30 days start');
      }

      let qualifyingAttemptIds: string[] = [];

      if (reason === 'no_pickup') {
        const attempts = await tx.contactAttempt.findMany({
          where: {
            jobSeekerId,
            hitId: null,
          },
          orderBy: { attemptedAt: 'asc' },
        });

        const byDay: Record<string, typeof attempts> = {};
        for (const att of attempts) {
          const dateKey = new Date(att.attemptedAt).toLocaleDateString('en-CA', {
            timeZone: 'Asia/Kolkata',
          });
          if (!byDay[dateKey]) {
            byDay[dateKey] = [];
          }
          byDay[dateKey].push(att);
        }

        let foundDayKey: string | null = null;
        let selectedIds: string[] = [];

        for (const [dayKey, dayAttempts] of Object.entries(byDay)) {
          const amNoPickupCall = dayAttempts.find(
            (a) =>
              a.channel === 'call' &&
              a.timeOfDay === 'am' &&
              a.outcome === 'no_pickup',
          );
          const pmNoPickupCall = dayAttempts.find(
            (a) =>
              a.channel === 'call' &&
              a.timeOfDay === 'pm' &&
              a.outcome === 'no_pickup',
          );
          const msgAttempt = dayAttempts.find(
            (a) => a.channel === 'whatsapp' || a.channel === 'sms',
          );

          if (amNoPickupCall && pmNoPickupCall && msgAttempt) {
            foundDayKey = dayKey;
            // Rev 211: "we tried to call you" goes on WhatsApp and SMS together; both legs are the proof.
            const messageIds = dayAttempts.filter((a) => a.channel === 'whatsapp' || a.channel === 'sms').map((a) => a.id);
            selectedIds = [amNoPickupCall.id, pmNoPickupCall.id, ...messageIds];
            break;
          }
        }

        if (!foundDayKey) {
          throw new BadRequestException(
            'Cannot record no_pickup hit: job seeker does not have required AM no-pickup call, PM no-pickup call, and WhatsApp/SMS attempt logged for the same day',
          );
        }

        qualifyingAttemptIds = selectedIds;
      }

      const recordedBy = actorId && actorId !== 'system' ? actorId : 'system';
      const now = new Date();

      const hit = await tx.jobSeekerHit.create({
        data: {
          jobSeekerId: jobSeeker.id,
          reason: rawReason,
          note: note ?? null,
          interviewId: meta?.interviewId ?? null,
          callRecordId: meta?.callRecordId ?? null,
          recordedBy,
          recordedAt: now,
        },
      });

      if (qualifyingAttemptIds.length > 0) {
        await tx.contactAttempt.updateMany({
          where: { id: { in: qualifyingAttemptIds } },
          data: { hitId: hit.id },
        });
      }

      const policy = await this.getPolicy();
      const newHitCount = jobSeeker.hitCount + 1;
      // A system hit never switches a profile off while `automatic_hits` is off.
      const isNowDeactivated = (isHumanActor || automaticHitsAreOn) && newHitCount >= policy.maxHits;
      const newStatus = isNowDeactivated ? 'deactivated' : jobSeeker.status;

      const updatedJobSeeker = await tx.jobSeeker.update({
        where: { id: jobSeeker.id },
        data: {
          hitCount: newHitCount,
          status: newStatus,
        },
        include: { trades: true, identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 } },
      });

      if (jobSeeker.status !== newStatus) {
        await recordStatusChange(tx, {
          subjectType: 'job_seeker',
          subjectId: jobSeeker.id,
          fromStatus: jobSeeker.status,
          toStatus: newStatus,
          changedByStaffId: recordedBy === 'system' ? null : recordedBy,
          reason: isNowDeactivated ? 'forfeited_three_hits' : undefined,
        });
      }

      // A hit the system or the job seeker caused (no pickup, declining on his link, no reply) is
      // the System's, never a staff member's (CEO check 5 Dec 2026).
      const auditActorId: string | null = actorId && actorId !== 'system' ? actorId : SYSTEM_ACTOR_ID;

      if (auditActorId) {
        await this.auditService.log({
          actorId: auditActorId,
          action: 'job_seeker.hit',
          entityType: 'job_seeker',
          entityCode: jobSeeker.code,
          before: {
            hitCount: jobSeeker.hitCount,
            status: jobSeeker.status,
          },
          after: {
            hitCount: updatedJobSeeker.hitCount,
            status: updatedJobSeeker.status,
            hitReason: reason,
            hitId: hit.id,
            recordedBy,
          },
          city: jobSeeker.city,
        }, tx);

        if (isNowDeactivated) {
          await this.auditService.log({
            actorId: auditActorId,
            action: 'job_seeker.deactivated',
            entityType: 'job_seeker',
            entityCode: jobSeeker.code,
            before: {
              status: jobSeeker.status,
              hitCount: jobSeeker.hitCount,
            },
            after: {
              status: updatedJobSeeker.status,
              hitCount: updatedJobSeeker.hitCount,
              reason: '3_hits_accumulated',
            },
            city: jobSeeker.city,
          }, tx);
        }
      }

      return {
        ...hit,
        hitCount: updatedJobSeeker.hitCount,
        status: updatedJobSeeker.status,
        jobSeeker: withCurrentJobSeekerFields(updatedJobSeeker),
      };
    });
  }

  /**
   * MANUAL HIT (owner, 26 Dec 2026): staff press "Add hit" by hand on a job seeker's profile. It is a separate path from
   * `recordHit`: no three-attempt proof is needed, a reason (no pickup, declined a suitable job, missed the interview) and a
   * written note (at least 5 characters) are required, and the hit is stored with the note prefix `[manual] ` so the profile can
   * tag it. It counts like any hit (hitCount + 1). Owner, 28 Dec 2026: the hit that reaches the limit forfeits the profile
   * (no refund), whatever the `automatic_hits` switch says; a Team Lead or above brings it back by undoing a hit.
   * "No reply to an offer" needs a real offer he has left unanswered for the policy's reply hours.
   */
  async recordManualHit(
    jobSeekerId: string,
    rawReason: string,
    rawNote: string | undefined,
    actorId: string,
    actorRole?: string,
    meta: { interviewId?: string; callRecordId?: string } = {},
  ) {
    if (!(MANUAL_HIT_REASONS as readonly string[]).includes(rawReason)) {
      throw new BadRequestException(`Invalid manual hit reason. Allowed: ${MANUAL_HIT_REASONS.join(', ')}`);
    }
    const note = typeof rawNote === 'string' ? rawNote.trim() : '';
    if (note.length < MANUAL_HIT_NOTE_MIN) {
      throw new BadRequestException(`A note of at least ${MANUAL_HIT_NOTE_MIN} characters is required for a manual hit`);
    }
    if (!actorId || actorId === 'system') {
      throw new ForbiddenException('A manual hit is pressed by a staff member');
    }
    let role = actorRole;
    if (!role) {
      const actorStaff = await this.prisma.staff.findUnique({ where: { id: actorId }, select: { role: true } });
      role = actorStaff?.role;
    }
    if (!role || !(MANUAL_HIT_ROLES as readonly string[]).includes(role)) {
      throw new ForbiddenException('Only call agents, field agents, team leads, managers and the CEO can add a manual hit');
    }

    return await this.prisma.$transaction(async (tx) => {
      const jobSeeker = await tx.jobSeeker.findUnique({ where: { id: jobSeekerId } });
      if (!jobSeeker) {
        throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
      }
      if (jobSeeker.status === 'deactivated') {
        throw new BadRequestException('Job seeker is already deactivated');
      }
      if (jobSeeker.status === PAID_WAITING_ID) {
        throw new BadRequestException('He is paid and waiting for the ID check: no hits until his 30 days start');
      }

      const policy = await this.getPolicy();
      const interviewId = await this.hitInterview(tx, jobSeeker.id, rawReason, meta.interviewId, policy.offerReplyHours);
      if (meta.callRecordId) await this.assertOwnCall(tx, jobSeeker, meta.callRecordId);

      const hit = await tx.jobSeekerHit.create({
        data: {
          jobSeekerId: jobSeeker.id,
          reason: rawReason,
          note: `${MANUAL_HIT_NOTE_PREFIX}${note}`,
          interviewId,
          callRecordId: meta.callRecordId || null,
          recordedBy: actorId,
          recordedAt: new Date(),
        },
      });

      const newHitCount = jobSeeker.hitCount + 1;
      const isNowDeactivated = newHitCount >= policy.maxHits;
      const newStatus = isNowDeactivated ? 'deactivated' : jobSeeker.status;

      const updatedJobSeeker = await tx.jobSeeker.update({
        where: { id: jobSeeker.id },
        data: { hitCount: newHitCount, status: newStatus },
        include: { trades: true, identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 } },
      });

      if (jobSeeker.status !== newStatus) {
        await recordStatusChange(tx, {
          subjectType: 'job_seeker',
          subjectId: jobSeeker.id,
          fromStatus: jobSeeker.status,
          toStatus: newStatus,
          changedByStaffId: actorId,
          reason: 'forfeited_three_hits',
        });
      }

      await this.auditService.log({
        actorId,
        action: 'job_seeker.hit',
        entityType: 'job_seeker',
        entityCode: jobSeeker.code,
        before: { hitCount: jobSeeker.hitCount, status: jobSeeker.status },
        after: {
          hitCount: updatedJobSeeker.hitCount,
          status: updatedJobSeeker.status,
          hitReason: rawReason,
          hitId: hit.id,
          recordedBy: actorId,
          manual: true,
        },
        city: jobSeeker.city,
      }, tx);

      if (isNowDeactivated) {
        await this.auditService.log({
          actorId,
          action: 'job_seeker.deactivated',
          entityType: 'job_seeker',
          entityCode: jobSeeker.code,
          before: { status: jobSeeker.status, hitCount: jobSeeker.hitCount },
          after: { status: updatedJobSeeker.status, hitCount: updatedJobSeeker.hitCount, reason: '3_hits_accumulated' },
          city: jobSeeker.city,
        }, tx);
      }

      return {
        ...hit,
        manual: true,
        note,
        hitCount: updatedJobSeeker.hitCount,
        status: updatedJobSeeker.status,
        jobSeeker: withCurrentJobSeekerFields(updatedJobSeeker),
      };
    });
  }

  /**
   * The offer a manual hit is about. A given one must be his. "No reply to an offer" needs an offer he has not answered
   * after the reply hours: the given one, else the latest such offer that carries no counted hit yet.
   */
  private async hitInterview(tx: Prisma.TransactionClient, jobSeekerId: string, reason: string, interviewId: string | undefined, replyHours: number): Promise<string | null> {
    if (reason !== 'offer_no_reply') {
      if (!interviewId) return null;
      const own = await tx.interview.findFirst({ where: { id: interviewId, jobSeekerId }, select: { id: true } });
      if (!own) throw new BadRequestException('That interview is not this job seeker’s');
      return own.id;
    }
    const counted = await tx.jobSeekerHit.findMany({ where: { jobSeekerId, reversedAt: null, supersededAt: null, interviewId: { not: null } }, select: { interviewId: true } });
    const offer = await tx.interview.findFirst({
      where: {
        jobSeekerId,
        status: { in: ['offered', 'no_reply'] },
        candidateRespondedAt: null,
        offerSentAt: { lte: new Date(Date.now() - replyHours * 60 * 60 * 1000) },
        AND: [interviewId ? { id: interviewId } : {}, { id: { notIn: counted.map((h) => h.interviewId as string) } }],
      },
      orderBy: { offerSentAt: 'desc' },
      select: { id: true },
    });
    if (!offer) throw new BadRequestException(`"No reply to an offer" needs an offer he has not answered for ${replyHours} hours and has no hit for yet`);
    return offer.id;
  }

  /** A call named on a hit must be a call with this person. */
  private async assertOwnCall(tx: Prisma.TransactionClient, seeker: { id: string; phone: string | null }, callRecordId: string): Promise<void> {
    const or: Prisma.CallRecordWhereInput[] = [{ subjectType: 'job_seeker', subjectId: seeker.id }];
    const phone = seeker.phone ? parseIndianMobile(seeker.phone) : null;
    if (phone) or.push({ customerPhoneHash: phoneProofHash(phone) });
    const own = await tx.callRecord.findFirst({ where: { id: callRecordId, OR: or }, select: { id: true } });
    if (!own) throw new BadRequestException('That call is not with this job seeker');
  }

  /**
   * Master Guide (decided 9 Nov): a job seeker who finds a job on his own (not through
   * Laboura) gets no refund; his profile is closed and he can come back later. Because
   * this costs him the ₹499 refund it is backed by an answered, recorded call with him.
   */
  async recordFoundOwnJob(
    jobSeekerId: string,
    actorId: string,
    input: { reason?: string | null; callRecordId?: string | null; followUpTaskId?: string | null },
  ) {
    const reason = input.reason?.trim();
    if (!reason) throw new BadRequestException('A reason is required to record that he found a job on his own');
    if (!input.callRecordId) {
      throw new BadRequestException('callRecordId of an answered call with him is required: it backs the end of his refund');
    }
    const seeker = await this.prisma.jobSeeker.findFirst({
      where: { OR: [{ id: jobSeekerId }, { code: jobSeekerId }] },
    });
    if (!seeker) throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    if (['closed', 'placed', 'deactivated'].includes(seeker.status)) {
      throw new BadRequestException(`Job seeker '${seeker.code}' is '${seeker.status}' and cannot be closed as found a job on his own`);
    }
    const call = await this.prisma.callRecord.findUnique({ where: { id: input.callRecordId } });
    if (!call || call.subjectType !== 'job_seeker' || call.subjectId !== seeker.id || !call.answered) {
      throw new BadRequestException('The call must be an answered call with this job seeker');
    }

    const now = this.consentClock?.now() ?? new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const moved = await tx.jobSeeker.updateMany({
        where: { id: seeker.id, status: seeker.status },
        data: { status: 'closed', foundOwnJobAt: now },
      });
      if (moved.count !== 1) throw new ConflictException('The job seeker changed while saving; try again');
      await recordStatusChange(tx, {
        subjectType: 'job_seeker',
        subjectId: seeker.id,
        fromStatus: seeker.status,
        toStatus: 'closed',
        changedByStaffId: actorId,
        reason: 'found_own_job',
        changedAt: now,
      });
      return tx.jobSeeker.findUniqueOrThrow({
        where: { id: seeker.id },
        include: { trades: true, identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 } },
      });
    });
    await this.auditService.log({
      actorId,
      action: 'job_seeker.found_own_job',
      entityType: 'job_seeker',
      entityCode: seeker.code,
      before: { status: seeker.status, foundOwnJobAt: null },
      after: {
        status: 'closed',
        foundOwnJobAt: now.toISOString(),
        refund: 'blocked',
        callRecordId: call.id,
        followUpTaskId: input.followUpTaskId ?? null,
      },
      changedFields: ['status', 'foundOwnJobAt'],
      reason,
      city: seeker.city,
    });
    return withCurrentJobSeekerFields(updated);
  }

  async approveRefund(
    id: string,
    dto: ApproveJobSeekerRefundDto,
    actorId: string,
  ) {
    const actor = await this.prisma.staff.findUnique({
      where: { id: actorId },
    });
    if (!actor) {
      throw new NotFoundException(`Staff '${actorId}' not found`);
    }

    const jobSeeker = await this.prisma.jobSeeker.findFirst({
      where: {
        OR: [{ id }, { code: id }],
      },
    });
    if (!jobSeeker) {
      throw new NotFoundException(`Job seeker '${id}' not found`);
    }

    // A caller's asOf stands in for the clock only in tests; production uses the server clock.
    const now = decisionTime(dto?.asOf);

    // Rev 211: a refund before a passed ID check, only when he asked (its own rules, refund-id-not-verified.ts).
    if (dto?.idNotVerified === true) return this.approveIdNotVerifiedRefund(jobSeeker, actor, dto, now);

    const guards = await loadJobSeekerRefundGuards(this.prisma, jobSeeker);

    const policy = await this.getPolicy();
    const activationPayment = await this.prisma.payment.findFirst({
      where: {
        jobSeekerId: jobSeeker.id,
        type: { in: ['activation', 'reactivation'] },
        status: { in: ['completed', 'succeeded'] },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    // A refund in his current guarantee: the one that gives back his latest paid ₹499
    // (by link; timestamps only for refunds made before the link existed). Paying again
    // after a refund starts a new guarantee (Master Guide), which may end in a refund of
    // its own. A payout the bank refused is retried, never made again.
    const existingRefundWhere = currentGuaranteeRefundWhere(jobSeeker.id, {
      latestPaidActivationId: activationPayment?.id ?? null,
      paymentReceivedAt: jobSeeker.paymentReceivedAt,
    });
    const existingRefund = await this.prisma.payment.findFirst({ where: existingRefundWhere });

    // A withdrawal after paying ends the guarantee only while it stands: given again later, it is back (rev 200).
    const standingWithdrawal = jobSeeker.paymentReceivedAt && this.prisma.consent
      ? (await loadStandingWithdrawals(this.prisma, [jobSeeker.id])).get(jobSeeker.id) ?? null
      : null;
    const withdrawnConsent = Boolean(standingWithdrawal && jobSeeker.paymentReceivedAt && standingWithdrawal >= jobSeeker.paymentReceivedAt);

    const openBypassFlag = this.prisma.reviewFlag
      ? await this.prisma.reviewFlag.findFirst({
          where: {
            subjectType: 'job_seeker',
            subjectId: jobSeeker.id,
            kind: 'bypass_suspected',
            status: 'open',
          },
        })
      : null;

    const bypassFollowUp = this.prisma.followUpTask
      ? await this.prisma.followUpTask.findFirst({
          where: {
            subjectType: 'job_seeker',
            subjectId: jobSeeker.id,
            kind: 'refund_check',
            answer: 'working_at_introduced_business',
          },
        })
      : null;

    // Goodwill (outside the rules): the CEO alone can give a ₹499 refund the rules do not
    // allow, with a written reason, audited (Master Guide: "Any refund outside the rules
    // (goodwill) always needs the CEO"). Finance cannot. Only the basics are checked: he
    // paid, and nothing has been refunded in this guarantee already.
    const goodwill = dto?.goodwill === true;
    const note = typeof dto?.reason === 'string' && dto.reason.trim() ? dto.reason.trim().slice(0, 500) : null;
    if (goodwill) {
      if (actor.role !== 'ceo') {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          code: 'goodwill_needs_ceo',
          message: 'A ₹499 refund outside the rules (goodwill) is the CEO\'s decision. Finance cannot approve one.',
        });
      }
      if (!note) {
        throw new BadRequestException('A refund outside the rules (goodwill) needs a written reason');
      }
      if (!jobSeeker.paymentReceivedAt || !activationPayment) {
        throw new BadRequestException(`Job seeker '${jobSeeker.code}' has no ₹499 received, so nothing can be refunded`);
      }
      if (existingRefund) {
        throw alreadyExists(`A refund for job seeker ${jobSeeker.code}`, existingRefund);
      }
    }

    // R4: say so first when this guarantee's refund was rejected (checked again under the lock below).
    if (jobSeeker.paymentReceivedAt) {
      const rejected = await findRefundRejection(this.prisma, { jobSeekerId: jobSeeker.id, guaranteeStartedAt: jobSeeker.paymentReceivedAt });
      assertRejectionOverride(rejected, actor, { overrideRejection: dto?.overrideRejection, reason: note });
    }

    // Owner, 22 Dec 2026 (two-part fee): the refund is what he really paid: the Rs 99, plus the Rs 400 when that was paid too.
    const paidTotal = activationPayment ? await paidInTotalFor(this.prisma, jobSeeker.id, activationPayment) : undefined;
    const eligibilityResult = goodwill
      ? null
      : evaluateJobSeekerRefundEligibility(
          {
            code: jobSeeker.code,
            paymentReceivedAt: jobSeeker.paymentReceivedAt,
            guaranteeStartsAt: jobSeeker.guaranteeStartsAt,
            status: jobSeeker.status,
            hasOfferRejectedHit: guards.hasOfferRejectedHit,
            hasExistingRefund: Boolean(existingRefund),
            activationPaymentPaise: paidTotal,
            guaranteeDays: policy.jobSeekerGuaranteeDays,
            hasWithdrawnEssentialConsent: Boolean(withdrawnConsent),
            hasOpenBypassFlag: Boolean(openBypassFlag),
            hasWorkingAtIntroducedBusinessFollowUp: Boolean(bypassFollowUp),
            refundCheckRecorded: guards.refundCheckRecorded,
            refundCheckWorkingElsewhere: guards.refundCheckWorkingElsewhere,
            hasOpenOfferReply: guards.hasOpenOfferReply,
          },
          now,
        );

    if (eligibilityResult && !eligibilityResult.eligible) {
      throw new BadRequestException(eligibilityResult.ineligibleReason!);
    }
    // The stored ₹499 he paid (old records never change), under the rules or as goodwill.
    const refundAmount = eligibilityResult ? eligibilityResult.amountPaise : (paidTotal ?? activationPayment!.amount);

    const paymentCode = await this.idService.generateCode('payment');
    // H2: one refund per ₹499 even when Approve is tapped twice or retried. The lock
    // makes the second request wait for the first; it then finds the refund and stops.
    // The partial unique index on refundsPaymentId refuses a second one in any case.
    let payment;
    try {
      payment = await this.prisma.$transaction(async (tx) => {
        await lockSubject(tx, refundLockKey.jobSeeker(jobSeeker.id));
        const again = await tx.payment.findFirst({ where: existingRefundWhere });
        if (again) throw alreadyExists(`A refund for job seeker ${jobSeeker.code}`, again);
        // R4: a refund rejected for this guarantee is raised again only by the CEO, overriding with a reason.
        if (jobSeeker.paymentReceivedAt) {
          const rejected = await findRefundRejection(tx, { jobSeekerId: jobSeeker.id, guaranteeStartedAt: jobSeeker.paymentReceivedAt });
          assertRejectionOverride(rejected, actor, { overrideRejection: dto?.overrideRejection, reason: note });
        }

        const p = await tx.payment.create({
          data: {
            code: paymentCode,
            city: jobSeeker.city,
            type: 'refund',
            amount: refundAmount,
            status: 'approved',
            approvedByStaffId: actor.id,
            approvedAt: now,
            gatewayReference: null,
            subjectType: 'job_seeker',
            subjectId: jobSeeker.id,
            jobSeekerId: jobSeeker.id,
            refundsPaymentId: activationPayment?.id ?? null,
            outsideRules: goodwill,
            approvalNote: goodwill ? note : null,
          },
        });

        await recordStatusChange(tx, {
          subjectType: 'payment',
          subjectId: p.id,
          fromStatus: null,
          toStatus: 'approved',
          changedByStaffId: actor.id,
          reason: goodwill ? 'goodwill_refund_approved_by_ceo' : 'job_seeker_guarantee_refund',
        });

        // His ₹499 goes back, so he leaves the matching pool until he pays again.
        await markJobSeekerRefunded(tx, jobSeeker, actor.id, now);

        return p;
      });
    } catch (error) {
      if (isDuplicatePayout(error)) {
        throw alreadyExists(
          `A refund for job seeker ${jobSeeker.code}`,
          await this.prisma.payment.findFirst({ where: existingRefundWhere }),
        );
      }
      throw error;
    }

    await this.auditService.log({
      action: 'refund_approved',
      entityType: 'JobSeeker',
      entityCode: jobSeeker.code,
      actorId: actor.id,
      city: jobSeeker.city,
      after: {
        paymentId: payment.id,
        paymentCode: payment.code,
        amount: payment.amount,
        type: 'refund',
        reason: dto?.reason ?? '30-day no-offer guarantee refund',
        outsideRules: goodwill,
        approvedByRole: actor.role,
        refundsPaymentId: payment.refundsPaymentId,
      },
      ...(goodwill ? { reason: note! } : {}),
    });

    // Phase 18 Task 4: When a refund becomes owed and the receiver has no account, send link
    if (this.paymentService?.sendPayoutDetailsLinkIfNoAccount) {
      await this.paymentService.sendPayoutDetailsLinkIfNoAccount(
        'job_seeker',
        jobSeeker.id,
        actor.id,
        actor.role,
        now,
      );
    }

    return payment;
  }

  /**
   * "Refund requested by the job seeker (ID not verified)" (Master Guide rev 211): he paid, no ID
   * check passed (under 18, failed, name mismatch or never finished) and he asked for his ₹499 back.
   * The CEO or Finance records and approves it in one step, as with the usual refund; never
   * automatic. Full ₹499 (the stored amount), to whoever paid; refused for a forged ID.
   */
  private async approveIdNotVerifiedRefund(
    jobSeeker: { id: string; code: string; city: string; status: string; paymentReceivedAt: Date | null; guaranteeStartsAt: Date | null },
    actor: { id: string; role: string },
    dto: ApproveJobSeekerRefundDto,
    now: Date,
  ) {
    const note = typeof dto?.reason === 'string' && dto.reason.trim() ? dto.reason.trim().slice(0, 500) : null;
    const activationPayment = await this.prisma.payment.findFirst({
      where: { jobSeekerId: jobSeeker.id, type: { in: ['activation', 'reactivation'] }, status: { in: ['completed', 'succeeded'] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const existingRefundWhere = currentGuaranteeRefundWhere(jobSeeker.id, {
      latestPaidActivationId: activationPayment?.id ?? null,
      paymentReceivedAt: jobSeeker.paymentReceivedAt,
    });
    const [existingRefund, forged, idCheckState] = await Promise.all([
      this.prisma.payment.findFirst({ where: existingRefundWhere }),
      loadForgedIdGuards(this.prisma, jobSeeker.id),
      idCheckStateOf(this.prisma, jobSeeker.id),
    ]);
    const verdict = evaluateIdNotVerifiedRefund({
      code: jobSeeker.code,
      status: jobSeeker.status,
      paymentReceivedAt: jobSeeker.paymentReceivedAt,
      guaranteeStartsAt: jobSeeker.guaranteeStartsAt,
      activationPaymentPaise: activationPayment ? await paidInTotalFor(this.prisma, jobSeeker.id, activationPayment) : null,
      hasExistingRefund: Boolean(existingRefund),
      ...forged,
    });
    if (!verdict.eligible) {
      if (existingRefund) throw alreadyExists(`A refund for job seeker ${jobSeeker.code}`, existingRefund);
      throw new BadRequestException(verdict.reason!);
    }
    const payer = await otherPayerLink(this.prisma, jobSeeker.id, activationPayment!.id);
    const paymentCode = await this.idService.generateCode('payment');
    let payment;
    try {
      payment = await this.prisma.$transaction(async (tx) => {
        await lockSubject(tx, refundLockKey.jobSeeker(jobSeeker.id));
        const again = await tx.payment.findFirst({ where: existingRefundWhere });
        if (again) throw alreadyExists(`A refund for job seeker ${jobSeeker.code}`, again);
        // The ID may have passed a moment ago (then the 30 days run instead): read him again under the lock.
        const fresh = await tx.jobSeeker.findUniqueOrThrow({ where: { id: jobSeeker.id }, select: { status: true, guaranteeStartsAt: true } });
        if (fresh.status !== PAID_WAITING_ID || fresh.guaranteeStartsAt) {
          throw new BadRequestException(`Job seeker '${jobSeeker.code}' is not waiting for his ID check any more`);
        }
        const p = await tx.payment.create({
          data: {
            code: paymentCode,
            city: jobSeeker.city,
            type: 'refund',
            amount: verdict.amountPaise,
            status: 'approved',
            approvedByStaffId: actor.id,
            approvedAt: now,
            gatewayReference: null,
            subjectType: 'job_seeker',
            subjectId: jobSeeker.id,
            jobSeekerId: jobSeeker.id,
            refundsPaymentId: activationPayment!.id,
            outsideRules: false,
            approvalNote: note,
            refundKind: ID_NOT_VERIFIED_REFUND_KIND,
            refundPayerLinkId: payer?.id ?? null,
          },
        });
        await recordStatusChange(tx, {
          subjectType: 'payment', subjectId: p.id, fromStatus: null, toStatus: 'approved',
          changedByStaffId: actor.id, reason: 'job_seeker_refund_id_not_verified',
        });
        await markJobSeekerRefunded(tx, { id: jobSeeker.id, status: fresh.status }, actor.id, now);
        return p;
      });
    } catch (error) {
      if (isDuplicatePayout(error)) {
        throw alreadyExists(`A refund for job seeker ${jobSeeker.code}`, await this.prisma.payment.findFirst({ where: existingRefundWhere }));
      }
      throw error;
    }
    await this.auditService.log({
      action: 'refund_approved',
      entityType: 'JobSeeker',
      entityCode: jobSeeker.code,
      actorId: actor.id,
      city: jobSeeker.city,
      after: {
        paymentId: payment.id,
        paymentCode: payment.code,
        amount: payment.amount,
        type: 'refund',
        refundKind: ID_NOT_VERIFIED_REFUND_KIND,
        idCheckState,
        refundToOtherPayer: Boolean(payer),
        approvedByRole: actor.role,
        refundsPaymentId: payment.refundsPaymentId,
      },
      reason: note ? `${ID_NOT_VERIFIED_REFUND_LABEL}: ${note}` : ID_NOT_VERIFIED_REFUND_LABEL,
    });
    // The payout details link goes to him only when he paid himself; a payer's refund is paid out by Finance to the payer.
    if (!payer && this.paymentService?.sendPayoutDetailsLinkIfNoAccount) {
      await this.paymentService.sendPayoutDetailsLinkIfNoAccount('job_seeker', jobSeeker.id, actor.id, actor.role, now);
    }
    return {
      ...payment,
      refundTo: payer ? { kind: 'other_payer' as const, maskedPhone: maskedPayerPhone(payer.phone), relation: payer.relation } : { kind: 'job_seeker' as const },
    };
  }

  async erase(id: string, actorId: string) {
    const actor = await this.prisma.staff.findUnique({
      where: { id: actorId },
    });
    if (!actor) {
      throw new NotFoundException(`Staff '${actorId}' not found`);
    }
    // A Manager erases only a record in his own reporting tree or one with no owner yet (AGENTS.md §7); another tree's is 404.
    if (actor.role === 'manager') {
      const wheres = await managerRecordWheres(this.prisma, actor.id);
      if (!(await managerSeesRecord(this.prisma, wheres, 'job_seeker', id))) {
        throw new NotFoundException('Job seeker not found');
      }
    }

    // One check for every way of deleting a profile (money, refunds, guarantee, placement, interview, vacancy, claim, bypass flag):
    // 409 ERASE_BLOCKED with every reason in plain words.
    await this.anonymisationService.assertCanErase('job_seeker', id);

    const res = await this.anonymisationService.anonymise(
      'job_seeker',
      id,
      'DPDP erasure request',
      actorId,
    );
    if (res.message.includes('already')) {
      return {
        message: 'Job seeker already erased',
        id: res.id,
        code: res.code,
        anonymisedAt: res.anonymisedAt,
      };
    }

    const updated = await this.prisma.jobSeeker.findUniqueOrThrow({
      where: { id: res.id },
      include: {
        trades: true,
        identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });

    return withCurrentJobSeekerFields(updated);
  }

  /**
   * Moves a job seeker from 'lead' to 'consented' once all required consents are granted.
   * Throws BadRequestException if called early or if candidate is not in 'lead' status.
   */
  async transitionToConsented(jobSeekerId: string, actorId?: string) {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
    });
    if (!seeker) {
      throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    }

    if (seeker.status !== 'lead') {
      throw new BadRequestException(
        `Job seeker must be in 'lead' status to transition to 'consented'. Current status: '${seeker.status}'`,
      );
    }

    if (!this.consentService) {
      throw new BadRequestException('ConsentService is not available');
    }

    const hasAll = await this.consentService.hasAllRequired('job_seeker', jobSeekerId);
    if (!hasAll) {
      throw new BadRequestException(
        'Cannot move job seeker to consented without all required consents granted',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.jobSeeker.update({
        where: { id: jobSeekerId },
        data: { status: 'consented' },
        include: { trades: true, identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 } },
      });

      await recordStatusChange(tx, {
        subjectType: 'job_seeker',
        subjectId: jobSeekerId,
        fromStatus: seeker.status,
        toStatus: 'consented',
        changedByStaffId: actorId ?? null,
        reason: 'all_required_consents_granted',
      });

      return withCurrentJobSeekerFields(updated);
    });
  }

  /**
   * Transitions status for a job seeker with closed-list and age enforcement:
   * - 'consented': delegates to transitionToConsented
   * - 'pending_activation', 'active', etc.: requires dateOfBirth and age >= 18
   */
  async transitionStatus(jobSeekerId: string, targetStatus: string, actorId?: string) {
    if (!isJobSeekerStatus(targetStatus)) {
      throw new BadRequestException(`Invalid job seeker status: '${targetStatus}'`);
    }

    if (targetStatus === 'consented') {
      return this.transitionToConsented(jobSeekerId, actorId);
    }
    if (targetStatus === 'closed') {
      throw new BadRequestException("Use 'found a job on his own' to close a profile; it records why the refund ends");
    }
    // These come only from what happened, never by hand: "refunded" from an approved ₹499
    // refund, "deactivated" from the third hit (guide check 12 Nov).
    if (targetStatus === 'refunded') {
      throw new BadRequestException('A profile becomes refunded only when his ₹499 refund is approved');
    }
    if (targetStatus === 'deactivated') {
      throw new BadRequestException('A profile is deactivated only by the third hit');
    }
    // Rev 211: "paid, waiting for ID" comes only from the ₹499 arriving before a passed ID check.
    if (targetStatus === PAID_WAITING_ID) {
      throw new BadRequestException('A profile is paid and waiting for the ID check only when his ₹499 arrives before the ID check');
    }

    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
    });
    if (!seeker) {
      throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    }
    // Coming back from deactivated, closed or refunded takes a new ₹499 payment, which
    // resets the hits and starts a new guarantee: use reactivate, never a plain status change.
    if (targetStatus === 'active' && REACTIVATABLE_STATUSES.includes(seeker.status)) {
      throw new BadRequestException(
        `A ${seeker.status} profile becomes active again only when he pays ₹499 again: use /job-seekers/:id/reactivate`,
      );
    }

    // Rev 211: he leaves "paid, waiting for ID" only when the ID check passes (that starts his 30 days).
    if (seeker.status === PAID_WAITING_ID) {
      throw new BadRequestException('He is paid and waiting for the ID check: he becomes active when the ID check passes');
    }

    validateJobSeekerAge(seeker.dateOfBirth, targetStatus);

    if (targetStatus === 'pending_activation') {
      const primaryTradeCount = await this.prisma.jobSeekerTrade.count({
        where: { jobSeekerId, isPrimary: true },
      });
      if (primaryTradeCount === 0) {
        throw new BadRequestException(
          'A primary trade is required before a job seeker can reach pending_activation',
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.jobSeeker.update({
        where: { id: jobSeekerId },
        data: { status: targetStatus },
        include: { trades: true, identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 } },
      });

      await recordStatusChange(tx, {
        subjectType: 'job_seeker',
        subjectId: jobSeekerId,
        fromStatus: seeker.status,
        toStatus: targetStatus,
        changedByStaffId: actorId ?? null,
      });

      return withCurrentJobSeekerFields(updated);
    });
  }

  async update(jobSeekerId: string, dto: Record<string, unknown>, actor: EditActor | string) {
    assertNoRawAadhaar(dto);

    let editActor: EditActor;
    if (typeof actor === 'string') {
      const staff = await this.prisma.staff.findUnique({
        where: { id: actor },
        select: { id: true, role: true, teamLeadId: true },
      });
      if (staff) {
        editActor = { id: staff.id, role: staff.role, teamLeadId: staff.teamLeadId };
      } else {
        editActor = { id: actor, role: 'manager' };
      }
    } else {
      editActor = actor;
    }

    const reason = typeof dto.reason === 'string' ? dto.reason : undefined;

    const neverEdited = NEVER_EDITED_JOB_SEEKER_FIELDS.filter((key) => key in dto);
    if (neverEdited.length) {
      throw new BadRequestException(`${neverEdited.join(', ')} cannot be changed by an edit`);
    }
    const filteredDto: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(dto)) {
      if (ALLOWED_JOB_SEEKER_UPDATE_FIELDS.has(key) && value !== undefined) {
        filteredDto[key] = value;
      }
    }
    // Owner, 21 Dec 2026: up to 3 preferred work areas, saved under their names in our Area list.
    if ('preferredLocalities' in filteredDto) {
      filteredDto.preferredLocalities = await normalisePreferredAreas(this.prisma, filteredDto.preferredLocalities);
    }
    // Owner, 28 Dec 2026: per-place km, "anywhere in the city" and what he needs from the job.
    if ('anywhereInCity' in filteredDto && typeof filteredDto.anywhereInCity !== 'boolean') {
      throw new BadRequestException('anywhereInCity must be true or false');
    }
    if ('jobNeeds' in filteredDto) filteredDto.jobNeeds = normaliseJobNeeds(filteredDto.jobNeeds);
    if ('preferredAreaKm' in filteredDto) {
      const places = (filteredDto.preferredLocalities as string[] | undefined)
        ?? (await this.prisma.jobSeeker.findUnique({ where: { id: jobSeekerId }, select: { preferredLocalities: true } }))?.preferredLocalities
        ?? [];
      filteredDto.preferredAreaKm = cleanPreferredAreaKm(filteredDto.preferredAreaKm, places);
    }
    // Numbers are compared and saved as +91 and 10 digits, so "9876543210" for a
    // saved "+919876543210" is no change (and needs no OTP).
    if (typeof filteredDto.phone === 'string' && filteredDto.phone.trim()) {
      filteredDto.phone = requireIndianMobile(filteredDto.phone, 'phone');
    }
    if ('whatsappPhone' in filteredDto) {
      filteredDto.whatsappPhone = optionalIndianMobile(filteredDto.whatsappPhone, 'whatsappPhone');
    }

    const { record, diff } = await this.editPolicyService.assertCanEdit({
      actor: editActor,
      entityType: 'job_seeker',
      entityId: jobSeekerId,
      updates: filteredDto,
      reason,
    });

    if (!diff || !diff.hasChange) {
      return withCurrentJobSeekerFields(record);
    }

    // Master Guide: if his number changes, the agent checks the NEW number by OTP, and
    // the live registration link (which carries the old number) is switched off.
    let phoneChange: { otpRequestId: string; phone: string } | null = null;
    if (diff.changedFields.includes('phone')) {
      const newPhone = typeof filteredDto.phone === 'string' ? filteredDto.phone.trim() : '';
      if (!newPhone) throw new BadRequestException('A new mobile number is required');
      const otpRequestId = typeof dto.phoneOtpRequestId === 'string' ? dto.phoneOtpRequestId
        : typeof dto.otpRequestId === 'string' ? dto.otpRequestId : null;
      if (!otpRequestId) {
        throw new BadRequestException('Changing the mobile number needs an OTP check on the new number: send an OTP to it and pass phoneOtpRequestId');
      }
      // M3: a code sent for a job seeker's number (purpose job_seeker), not one from another flow.
      if (!(await this.otpService.isVerified(otpRequestId, newPhone, 'job_seeker'))) {
        throw new BadRequestException('The new mobile number must pass OTP verification before it is saved');
      }
      const taken = await this.prisma.jobSeeker.findFirst({
        where: { phone: { in: mobileLookupValues(newPhone) }, id: { not: record.id as string } },
        select: { id: true, code: true },
      });
      if (taken && taken.id !== record.id) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          message: 'Already registered — open it. A job seeker with this mobile number already exists',
          existingJobSeekerCode: taken.code,
        });
      }
      filteredDto.phone = newPhone;
      phoneChange = { otpRequestId, phone: newPhone };
    }
    if (phoneChange && !(await this.otpService.consumeVerified(phoneChange.otpRequestId, phoneChange.phone, 'job_seeker'))) {
      throw new BadRequestException('This verified OTP request has already been used or expired');
    }

    const data: Record<string, unknown> = {};
    for (const key of diff.changedFields) {
      if (['dateOfBirth', 'availableFrom', 'lookingSince'].includes(key)) {
        data[key] = filteredDto[key] ? new Date(filteredDto[key] as string) : null;
      } else {
        data[key] = filteredDto[key];
      }
    }

    const updated = await this.prisma.jobSeeker.update({
      where: { id: record.id as string },
      data: phoneChange ? { ...data, phoneVerified: true } : data,
      include: { trades: true, identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });

    if (phoneChange) {
      const now = this.consentClock?.now() ?? new Date();
      const revoked = this.publicLinks
        ? await this.publicLinks.revokeActive('registration', 'job_seeker', updated.id, now)
        : { count: 0 };
      await this.auditService.log({
        actorId: editActor.id,
        action: 'job_seeker.phone_changed',
        entityType: 'job_seeker',
        entityCode: updated.code,
        after: { phoneVerifiedByOtp: true, registrationLinksRevoked: revoked.count },
        // The number itself is logged (as "[changed]") by the job_seeker.update entry.
        changedFields: ['phoneVerified'],
        reason: reason ?? 'Mobile number changed after OTP on the new number',
        city: updated.city,
      });
      // M3: the old number is told.
      await sendPhoneChangedNotice(this.messagingService, { subjectType: 'job_seeker', subjectId: updated.id, code: updated.code, oldPhone: record.phone as string, newPhone: phoneChange.phone });
      // 6 Dec 2026: his Laboura app account on the old number moves with the record (lost old SIM).
      await moveCustomerAccountWithRecord(this.prisma, this.auditService, { subjectType: 'job_seeker', subjectId: updated.id, subjectCode: updated.code, oldPhone: record.phone as string, newPhone: phoneChange.phone, actorId: editActor.id, now, messaging: this.messagingService });
    }

    let guaranteeFloorPaise = updated.guaranteeFloorPaise;
    if (diff.changedFields.some((field) => ['minSalary', 'salaryPeriod'].includes(field))) {
      const recalculated = await this.recalculateGuaranteeFloor(updated.id, editActor.id);
      if (recalculated) guaranteeFloorPaise = recalculated.guaranteeFloorPaise;
    }

    await this.editPolicyService.logEdit({
      actorId: editActor.id,
      entityType: 'job_seeker',
      entityCode: record.code as string,
      diff,
      reason,
      city: record.city as string | undefined,
    });

    return withCurrentJobSeekerFields({ ...updated, guaranteeFloorPaise });
  }

  /**
   * Updates profile fields from Phase 12 redesign.
   * Never writes to deprecated columns (tradeSkill, kycStatus, kycReference).
   */
  async updateProfile(jobSeekerId: string, dto: UpdateJobSeekerProfileDto, actor?: EditActor | string) {
    return this.update(jobSeekerId, dto as unknown as Record<string, unknown>, actor ?? 'system');
  }

  async uploadPhoto(jobSeekerId: string, photo: { buffer: Buffer; mimetype: string }, actorId: string) {
    // The type kept with the file is read from its bytes, else one of the photo types: never an SVG or a page a browser would run.
    const claimed = photo.mimetype.toLowerCase();
    const contentType = detectSelfieImageType(photo.buffer) ?? (PHOTO_TYPES.includes(claimed) ? claimed : null);
    if (!photo.buffer.length || !contentType) {
      throw new BadRequestException('A valid image file is required');
    }
    const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: jobSeekerId } });
    if (!seeker) throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    const consent = await this.prisma.consent.findFirst({
      where: {
        subjectType: 'job_seeker',
        subjectId: seeker.id,
        purpose: 'profile_sharing',
        granted: true,
        grantedAt: { not: null },
        withdrawnAt: null,
      },
      select: { id: true },
    });
    if (!consent) throw new ForbiddenException('Active profile_sharing consent is required to upload a photo');
    if (!this.photoStorage || !this.consentClock) throw new Error('Candidate photo storage is not configured');

    const path = `job-seekers/${seeker.id}/profile-photo`;
    const photoTakenAt = this.consentClock.now();
    await this.photoStorage.put(path, photo.buffer, contentType);
    const updated = await this.prisma.jobSeeker.update({
      where: { id: seeker.id },
      data: { photoStoragePath: path, photoTakenAt },
    });
    await this.auditService.log({
      actorId,
      action: 'job_seeker.photo_uploaded',
      entityType: 'job_seeker',
      entityCode: seeker.code,
      before: { photoStoragePath: seeker.photoStoragePath, photoTakenAt: seeker.photoTakenAt?.toISOString() ?? null },
      after: { photoStoragePath: path, photoTakenAt: photoTakenAt.toISOString() },
      changedFields: ['photoStoragePath', 'photoTakenAt'],
      city: seeker.city,
    });
    // Rev 211: consent and selfie done → "your details are saved, next pay ₹499" with his link.
    await this.flowEvents?.selfieSaved({ jobSeekerId: seeker.id, now: photoTakenAt });
    return { jobSeekerId: updated.id, photoTakenAt: updated.photoTakenAt, expiresInSeconds: CANDIDATE_PHOTO_LINK_TTL_SECONDS };
  }

  async getRegistrationStatus(jobSeekerId: string) {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
      include: {
        identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 },
        payments: { where: { type: 'activation' }, orderBy: { createdAt: 'desc' }, take: 5 },
      },
    });
    if (!seeker) throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    const now = this.consentClock?.now() ?? new Date();
    const [consents, link, paymentOnlyLink, under18Stop, anyVerified, latestLink] = await Promise.all([
      this.prisma.consent.findMany({
        where: { subjectType: 'job_seeker', subjectId: seeker.id, granted: true, withdrawnAt: null },
        orderBy: { grantedAt: 'desc' },
      }),
      this.prisma.publicLink.findFirst({
        where: { purpose: 'registration', subjectType: 'job_seeker', subjectId: seeker.id, revokedAt: null, usedAt: null, expiresAt: { gt: now } },
        orderBy: { createdAt: 'desc' },
        select: { expiresAt: true },
      }),
      this.prisma.publicLink.findFirst({
        where: { purpose: 'payment_only', subjectType: 'job_seeker', subjectId: seeker.id, revokedAt: null, usedAt: null, expiresAt: { gt: now } },
        orderBy: { createdAt: 'desc' },
        select: { expiresAt: true },
      }),
      this.prisma.identityVerification.findFirst({
        where: { jobSeekerId: seeker.id, method: 'aadhaar_qr', vendor: 'uidai_secure_qr', isAdult: false, under18LiftedAt: null },
        select: { id: true },
      }),
      // Any verified check counts, not only the latest (guarantee-start.ts PASSED_ID_WHERE).
      this.prisma.identityVerification.findFirst({
        where: { jobSeekerId: seeker.id, status: 'verified', nameMatches: true, isAdult: true },
        select: { id: true },
      }),
      // Owner, 20 Dec 2026: the agent sees whether he opened the latest link he was sent.
      this.prisma.publicLink.findFirst({
        where: { purpose: 'registration', subjectType: 'job_seeker', subjectId: seeker.id, revokedAt: null },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true, expiresAt: true, openedAt: true, lastSeenAt: true, usedAt: true, metadata: true },
      }),
    ]);
    const latestVerification = seeker.identityVerifications[0];
    // 28 Dec 2026: paying one of the Rs 99 / Rs 499 requests closes the other; a closed request never hides the payment made.
    const latestPayment = (seeker.paymentReceivedAt ? seeker.payments.find((row) => row.status !== 'failed') : undefined) ?? seeker.payments[0];
    const requiredConsents = ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'job_updates'];
    const consentCount = requiredConsents.filter((purpose) => consents.some((consent) => consent.purpose === purpose)).length;
    const phone = { state: seeker.phoneVerified ? 'done' : 'not_started', time: seeker.phoneVerified ? seeker.createdAt : null, reason: null };
    const consent = {
      state: consentCount === requiredConsents.length ? 'done' : consentCount > 0 ? 'in_progress' : 'not_started',
      time: consents[0]?.grantedAt ?? null,
      reason: null,
    };
    // Owner, 21 Dec 2026: on a consent-only link the selfie and ID check are not asked; the real state is still shown (never faked as done).
    const selfieIdRequired = this.registrationSteps ? await this.registrationSteps.requiredForSeeker(seeker.id) : true;
    const selfie = {
      state: seeker.photoStoragePath ? 'done' : 'not_started',
      time: seeker.photoTakenAt,
      reason: null,
      required: selfieIdRequired,
    };
    // Both checks are in-house (rev 154): the Aadhaar QR is decided at once; another ID waits
    // for the Team Lead. A standing under-18 stop is stuck until a Manager or the CEO lifts it.
    // 4 Dec 2026: a genuine Aadhaar whose name differs is "partly verified", with why (design §3).
    // This answer is only for staff who may already read this job seeker (the route's scope).
    const partlyVerified = latestVerification?.status === 'pending' && !anyVerified ? await staffPartlyVerifiedOf(this.prisma, seeker) : null;
    const idCheck = {
      required: selfieIdRequired,
      partlyVerified,
      state: under18Stop
        ? 'stuck'
        : anyVerified || (latestVerification?.status === 'verified' && latestVerification.isAdult === true && latestVerification.nameMatches === true)
          ? 'done'
          : latestVerification
            ? 'in_progress'
            : 'not_started',
      time: latestVerification?.verifiedAt ?? latestVerification?.createdAt ?? null,
      reason: under18Stop
        ? 'Under 18: registration stops (only a Manager or the CEO can lift it)'
        : partlyVerified
          ? partlyVerified.status
          : latestVerification?.status === 'pending'
          ? "Waiting for the Team Lead's ID check"
          : latestVerification?.failureReason ?? null,
    };
    const payment = {
      // Rev 211: "paid, waiting for ID" has paid even when no payment row is at hand.
      state: latestPayment?.status === 'succeeded' || latestPayment?.status === 'completed' || seeker.status === PAID_WAITING_ID
        ? 'done'
        : seeker.guaranteeFloorPaise === null
          ? 'stuck'
          : latestPayment?.status === 'pending'
            ? 'in_progress'
            : 'not_started',
      time: latestPayment?.confirmedAt ?? latestPayment?.createdAt ?? null,
      reason: seeker.guaranteeFloorPaise === null ? 'Waiting for the new trade to be added in the Command Center' : null,
    };
    const policyNow = await this.pricingService.current();
    return {
      jobSeekerId: seeker.id,
      // Rev 211 (25 Nov): Consent → Selfie → Payment → ID check (the keys in that order).
      steps: { phone, consent, selfie, payment, idCheck },
      /** false: his latest link is a call-centre link and the CEO switch is off: consent (and the ₹499) only. */
      selfieIdRequired,
      /** Paid, and no ID check has passed yet: "Paid, waiting for ID" (not active, no clock). */
      paidWaitingForId: selfieIdRequired && seeker.status === PAID_WAITING_ID,
      /** When his 30 days started (paid and ID passed) and when they end; null until then. */
      guaranteeStartsAt: seeker.guaranteeStartsAt,
      guaranteeEndsAt: seeker.guaranteeStartsAt ? refundGuaranteeDeadline(seeker.guaranteeStartsAt, policyNow.jobSeekerGuaranteeDays) : null,
      registrationLinkExpiresAt: link?.expiresAt ?? null,
      /** The latest link he was sent (any state): when it went, when he first opened it, when he was last on it. */
      latestLink: latestLink
        ? {
            kind: latestLinkKind(latestLink.metadata),
            sentAt: latestLink.createdAt,
            openedAt: latestLink.openedAt ?? latestLink.lastSeenAt ?? null,
            lastSeenAt: latestLink.lastSeenAt,
            expiresAt: latestLink.expiresAt,
            live: !latestLink.usedAt && latestLink.expiresAt.getTime() > now.getTime(),
          }
        : null,
      paymentOnlyLink: {
        live: Boolean(paymentOnlyLink),
        expiresAt: paymentOnlyLink?.expiresAt ?? null,
        validMinutes: await this.pricingService.current().then((p) => (Number.isInteger(p.paymentOnlyLinkMinutes) && p.paymentOnlyLinkMinutes > 0 ? p.paymentOnlyLinkMinutes : 15)),
      },
    };
  }

  async createPaymentOnlyLink(jobSeekerId: string, recipientPhone: string, actorId: string, relation?: string, channel?: 'whatsapp' | 'sms', firstPayment = false, noSend = false) {
    if (!this.publicLinks || !this.messagingService) throw new BadRequestException('Payment-only links are not configured');
    if (relation !== undefined && relation !== null && !(PAYMENT_PAYER_RELATIONS as readonly string[]).includes(relation)) {
      throw new BadRequestException(`relation must be one of: ${PAYMENT_PAYER_RELATIONS.join(', ')}`);
    }
    const phone = requireIndianMobile(recipientPhone, 'phone');
    const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: jobSeekerId } });
    if (!seeker) throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    if (seeker.status === 'banned') throw new ForbiddenException(BANNED_MESSAGE);
    if (sameIndianMobile(phone, seeker.phone)) {
      throw new BadRequestException('The payment-only link must use another number');
    }
    const pricing = await this.pricingService.current();
    // The ₹99 and ₹499 requests can both be open: the call centre's payer pays the first part, a field agent's the full fee.
    const open = await this.prisma.payment.findMany({
      where: { jobSeekerId: seeker.id, type: 'activation', status: 'pending', expectedAmountPaise: { not: null } },
      orderBy: { createdAt: 'desc' },
    });
    const wanted = firstPayment ? pricing.firstPaymentPaise : pricing.activationFeePaise;
    let payment = open.find((row) => row.expectedAmountPaise === wanted) ?? open[0] ?? null;
    // 21 Nov: say plainly why someone else cannot pay yet (the money and ID rules themselves are unchanged).
    if (!payment) {
      throw new BadRequestException(
        'Someone else can pay once the job seeker has opened the payment step on his link and agreed to the terms there. Ask him to open his link, then send the payment-only link again.',
      );
    }
    // Owner, 28 Dec 2026: staff send it only to a number saved on his record (save the payer's number first). His own link
    // page ('system') is his own choice of payer, as before.
    if (actorId !== 'system') await assertOwnNumber(this.prisma, 'job_seeker', seeker.id, phone);
    // Rev 211: payment comes before the ID check, so only an under-18 stop refuses someone else paying.
    await this.assertIdReadyForPayment(seeker);
    await this.assertTermsCurrent(seeker.id);
    // Owner, 22 Dec 2026: from the call centre, someone else pays the Rs 99 too, unless the payer already gave a bank
    // reference for the request that is open.
    if (firstPayment && payment.expectedAmountPaise !== pricing.firstPaymentPaise && !payment.payerUtrHint) {
      payment = await this.prisma.$transaction((tx) =>
        this.upiCollectionService.createRequestRecord(tx, {
          type: 'activation', subjectType: 'job_seeker', subjectId: seeker.id, amountPaise: pricing.firstPaymentPaise, city: seeker.city, jobSeekerId: seeker.id,
        }),
      );
    }

    const now = this.consentClock?.now() ?? new Date();
    await this.publicLinks.revokeActive('payment_only', 'job_seeker', seeker.id, now);
    // C-Pricing "Payment-only link" (PricingPolicy.paymentOnlyLinkMinutes, 15 by default).
    const validMinutes = Number.isInteger(pricing.paymentOnlyLinkMinutes) && pricing.paymentOnlyLinkMinutes > 0 ? pricing.paymentOnlyLinkMinutes : 15;
    const expiresAt = new Date(now.getTime() + validMinutes * 60 * 1000);
    const { token } = await this.publicLinks.create({
      purpose: 'payment_only',
      subjectType: 'job_seeker',
      subjectId: seeker.id,
      phone,
      language: PRODUCT_LANGUAGE,
      expiresAt,
      createdByStaffId: actorId,
      metadata: { paymentId: payment.id, ...(relation ? { relation } : {}) },
    });
    const link = publicPageLink('paymentOnly', token);
    const variables = {
      link,
      firstName: seeker.name.trim().split(/\s+/)[0] ?? seeker.name,
      code: seeker.code,
      amountPaise: String(payment.expectedAmountPaise),
      amount: `${Math.floor((payment.expectedAmountPaise ?? 0) / 100)}.${String((payment.expectedAmountPaise ?? 0) % 100).padStart(2, '0')}`,
    };
    // "Copy link" (23 Dec 2026): the same link, sent to nobody; the agent pastes the text in the payer's chat.
    if (noSend) {
      await this.auditService.log({
        actorId, action: 'job_seeker.link_copied', entityType: 'job_seeker', entityCode: seeker.code,
        after: { kind: 'payment_only', expiresAt: expiresAt.toISOString(), ...(relation ? { relation } : {}) },
        reason: 'Copy link to paste in the chat', city: seeker.city,
      });
      return { success: true, expiresAt, validMinutes, sentBy: null, link, text: renderTemplate('payment_only_link', variables) };
    }
    // "Send on WhatsApp" (SMS as backup) or "Send by SMS" (rev 211).
    const sent = await this.messagingService.sendOn(channel, {
      template: 'payment_only_link',
      subjectType: 'job_seeker',
      subjectId: seeker.id,
      recipientPhone: phone,
      variables,
    });
    await this.auditService.log({
      actorId,
      action: 'job_seeker.payment_only_link_created',
      entityType: 'job_seeker',
      entityCode: seeker.code,
      before: null,
      after: { expiresAt: expiresAt.toISOString(), ...(relation ? { relation } : {}) },
      changedFields: ['paymentOnlyLink'],
      city: seeker.city,
    });
    return { success: true, expiresAt, validMinutes, sentBy: sent.channel, ...whyNotSent(sent) };
  }

  // --- Trades (Phase 12 Task 3) ---

  async addTrade(jobSeekerId: string, dto: CreateJobSeekerTradeDto, actorId?: string) {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
    });
    if (!seeker) {
      throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    }

    if (!dto.trade || !dto.trade.trim()) {
      throw new BadRequestException('Trade is required');
    }

    const existingTrades = await this.prisma.jobSeekerTrade.findMany({
      where: { jobSeekerId },
    });

    if (existingTrades.length >= 3) {
      throw new BadRequestException('A job seeker cannot have more than 3 trades');
    }

    const normalizedTrade = normalizeTradeName(dto.trade);
    if (existingTrades.some((t) => t.trade.toLowerCase() === normalizedTrade.toLowerCase())) {
      throw new ConflictException(`Trade '${normalizedTrade}' already exists for this job seeker`);
    }

    // Exactly one isPrimary = true when any row exists
    let isPrimary = false;
    if (existingTrades.length === 0) {
      isPrimary = true;
    } else if (dto.isPrimary === true) {
      isPrimary = true;
      await this.prisma.jobSeekerTrade.updateMany({
        where: { jobSeekerId, isPrimary: true },
        data: { isPrimary: false },
      });
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.jobSeekerTrade.create({
        data: {
          jobSeekerId,
          trade: normalizedTrade,
          yearsExperience: dto.yearsExperience ?? 0,
          isPrimary,
        },
      });
      await this.tradeService.recordSuggestion(tx, normalizedTrade, actorId ?? null, 'job_seeker', jobSeekerId);
      return row;
    });

    if (isPrimary) {
      await this.recalculateGuaranteeFloor(jobSeekerId, actorId ?? 'system');
    }

    if (actorId && actorId !== 'system') {
      await this.auditService.log({
        actorId,
        action: 'job_seeker.trade_added',
        entityType: 'job_seeker_trade',
        entityCode: seeker.code,
        changedFields: ['trade', 'yearsExperience', 'isPrimary'],
        city: seeker.city,
      });
    }

    return created;
  }

  async getTrades(jobSeekerId: string) {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
    });
    if (!seeker) {
      throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    }

    return this.prisma.jobSeekerTrade.findMany({
      where: { jobSeekerId },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    });
  }

  async updateTrade(
    jobSeekerId: string,
    tradeId: string,
    dto: UpdateJobSeekerTradeDto,
    actorId?: string,
  ) {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
    });
    if (!seeker) {
      throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    }

    const trade = await this.prisma.jobSeekerTrade.findFirst({
      where: { id: tradeId, jobSeekerId },
    });
    if (!trade) {
      throw new NotFoundException(`Trade '${tradeId}' not found for job seeker '${jobSeekerId}'`);
    }

    const data: Record<string, unknown> = {};

    if (dto.trade !== undefined) {
      const normalized = normalizeTradeName(dto.trade);
      if (!normalized) {
        throw new BadRequestException('Trade cannot be empty');
      }
      const duplicate = await this.prisma.jobSeekerTrade.findFirst({
        where: {
          jobSeekerId,
          trade: { equals: normalized, mode: 'insensitive' },
          id: { not: tradeId },
        },
      });
      if (duplicate) {
        throw new ConflictException(`Trade '${normalized}' already exists for this job seeker`);
      }
      data.trade = normalized;
    }

    if (dto.yearsExperience !== undefined) {
      data.yearsExperience = dto.yearsExperience;
    }

    if (dto.isPrimary !== undefined) {
      if (dto.isPrimary === false && trade.isPrimary) {
        throw new BadRequestException('Exactly one trade must be primary');
      }
      if (dto.isPrimary === true) {
        await this.prisma.jobSeekerTrade.updateMany({
          where: { jobSeekerId, id: { not: tradeId }, isPrimary: true },
          data: { isPrimary: false },
        });
        data.isPrimary = true;
      }
    }

    const updated = await this.prisma.jobSeekerTrade.update({
      where: { id: tradeId },
      data,
    });
    if (typeof data.trade === 'string') {
      await this.prisma.$transaction((tx) => this.tradeService.recordSuggestion(
        tx,
        data.trade as string,
        actorId ?? null,
        'job_seeker',
        jobSeekerId,
      ));
    }
    if (trade.isPrimary || dto.isPrimary === true || typeof data.trade === 'string') {
      await this.recalculateGuaranteeFloor(jobSeekerId, actorId ?? 'system');
    }

    if (actorId && actorId !== 'system') {
      await this.auditService.log({
        actorId,
        action: 'job_seeker.trade_updated',
        entityType: 'job_seeker_trade',
        entityCode: seeker.code,
        changedFields: Object.keys(data),
        city: seeker.city,
      });
    }

    return updated;
  }

  async deleteTrade(jobSeekerId: string, tradeId: string, actorId?: string) {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
    });
    if (!seeker) {
      throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    }

    const trade = await this.prisma.jobSeekerTrade.findFirst({
      where: { id: tradeId, jobSeekerId },
    });
    if (!trade) {
      throw new NotFoundException(`Trade '${tradeId}' not found for job seeker '${jobSeekerId}'`);
    }

    await this.prisma.jobSeekerTrade.delete({
      where: { id: tradeId },
    });

    if (trade.isPrimary) {
      const nextPrimary = await this.prisma.jobSeekerTrade.findFirst({
        where: { jobSeekerId },
        orderBy: { createdAt: 'asc' },
      });
      if (nextPrimary) {
        await this.prisma.jobSeekerTrade.update({
          where: { id: nextPrimary.id },
          data: { isPrimary: true },
        });
      }
      await this.recalculateGuaranteeFloor(jobSeekerId, actorId ?? 'system');
    }

    if (actorId && actorId !== 'system') {
      await this.auditService.log({
        actorId,
        action: 'job_seeker.trade_deleted',
        entityType: 'job_seeker_trade',
        entityCode: seeker.code,
        changedFields: ['id'],
        city: seeker.city,
      });
    }

    return { success: true };
  }

  // --- Languages (Phase 12 Task 3) ---

  async addLanguage(jobSeekerId: string, dto: CreateJobSeekerLanguageDto, actorId?: string) {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
    });
    if (!seeker) {
      throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    }

    if (!dto.language || !dto.language.trim()) {
      throw new BadRequestException('Language is required');
    }

    const normalizedLang = dto.language.trim();
    const existing = await this.prisma.jobSeekerLanguage.findFirst({
      where: {
        jobSeekerId,
        language: { equals: normalizedLang, mode: 'insensitive' },
      },
    });
    if (existing) {
      throw new ConflictException(`Language '${normalizedLang}' already exists for this job seeker`);
    }

    const created = await this.prisma.jobSeekerLanguage.create({
      data: {
        jobSeekerId,
        language: normalizedLang,
        speaks: dto.speaks ?? false,
        reads: dto.reads ?? false,
        writes: dto.writes ?? false,
      },
    });

    if (actorId && actorId !== 'system') {
      await this.auditService.log({
        actorId,
        action: 'job_seeker.language_added',
        entityType: 'job_seeker_language',
        entityCode: seeker.code,
        changedFields: ['language', 'speaks', 'reads', 'writes'],
        city: seeker.city,
      });
    }

    return created;
  }

  async getLanguages(jobSeekerId: string) {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
    });
    if (!seeker) {
      throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    }

    return this.prisma.jobSeekerLanguage.findMany({
      where: { jobSeekerId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async updateLanguage(
    jobSeekerId: string,
    languageId: string,
    dto: UpdateJobSeekerLanguageDto,
    actorId?: string,
  ) {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
    });
    if (!seeker) {
      throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    }

    const lang = await this.prisma.jobSeekerLanguage.findFirst({
      where: { id: languageId, jobSeekerId },
    });
    if (!lang) {
      throw new NotFoundException(
        `Language '${languageId}' not found for job seeker '${jobSeekerId}'`,
      );
    }

    const data: Record<string, unknown> = {};

    if (dto.language !== undefined) {
      const normalized = dto.language.trim();
      if (!normalized) {
        throw new BadRequestException('Language cannot be empty');
      }
      const duplicate = await this.prisma.jobSeekerLanguage.findFirst({
        where: {
          jobSeekerId,
          language: { equals: normalized, mode: 'insensitive' },
          id: { not: languageId },
        },
      });
      if (duplicate) {
        throw new ConflictException(
          `Language '${normalized}' already exists for this job seeker`,
        );
      }
      data.language = normalized;
    }

    if (dto.speaks !== undefined) data.speaks = dto.speaks;
    if (dto.reads !== undefined) data.reads = dto.reads;
    if (dto.writes !== undefined) data.writes = dto.writes;

    const updated = await this.prisma.jobSeekerLanguage.update({
      where: { id: languageId },
      data,
    });

    if (actorId && actorId !== 'system') {
      await this.auditService.log({
        actorId,
        action: 'job_seeker.language_updated',
        entityType: 'job_seeker_language',
        entityCode: seeker.code,
        changedFields: Object.keys(data),
        city: seeker.city,
      });
    }

    return updated;
  }

  async deleteLanguage(jobSeekerId: string, languageId: string, actorId?: string) {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
    });
    if (!seeker) {
      throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    }

    const lang = await this.prisma.jobSeekerLanguage.findFirst({
      where: { id: languageId, jobSeekerId },
    });
    if (!lang) {
      throw new NotFoundException(
        `Language '${languageId}' not found for job seeker '${jobSeekerId}'`,
      );
    }

    await this.prisma.jobSeekerLanguage.delete({
      where: { id: languageId },
    });

    if (actorId && actorId !== 'system') {
      await this.auditService.log({
        actorId,
        action: 'job_seeker.language_deleted',
        entityType: 'job_seeker_language',
        entityCode: seeker.code,
        changedFields: ['id'],
        city: seeker.city,
      });
    }

    return { success: true };
  }

  /** The ID checks of a job seeker for the Team Lead / Manager / CEO in scope: only what the screens need. */
  async getIdentityVerifications(jobSeekerId: string, actor: { id: string; role: string }, access: IdCheckAccessService) {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
      select: { id: true, registeredByStaffId: true },
    });
    if (!seeker) {
      throw new NotFoundException(`Job seeker not found: ${jobSeekerId}`);
    }
    await access.assertCanView(actor, seeker.registeredByStaffId);
    const rows = await this.prisma.identityVerification.findMany({
      where: { jobSeekerId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, method: true, vendor: true, status: true, last4: true, nameMatches: true, isAdult: true, phoneLinked: true,
        verifiedAt: true, failureReason: true, createdAt: true, under18LiftedAt: true,
      },
    });
    return rows.map(({ vendor, last4, ...row }) => {
      const uidai = verifiedByUidai({ method: row.method, vendor });
      return {
        ...row,
        verifiedByUidai: uidai,
        checkedBy: uidai ? 'uidai_signature' : vendor === 'team_lead_check' ? 'team_lead' : 'other',
        maskedReference: uidai ? maskedAadhaarReference(last4) : null,
        idNumberLast4: row.method !== 'aadhaar_qr' ? last4 : null,
        under18Stop: uidai && row.isAdult === false && !row.under18LiftedAt,
      };
    });
  }

  async reverseHit(
    hitId: string,
    reversalReason: string,
    actorId: string,
    actorRole?: string,
  ) {
    if (!reversalReason || !reversalReason.trim()) {
      throw new BadRequestException('reversalReason is required');
    }

    const hit = await this.prisma.jobSeekerHit.findUnique({
      where: { id: hitId },
      include: { jobSeeker: true },
    });
    if (!hit) {
      throw new NotFoundException(`Job seeker hit '${hitId}' not found`);
    }

    if (hit.reversedAt) {
      throw new BadRequestException(`Hit '${hitId}' has already been reversed`);
    }
    if (hit.supersededAt) {
      throw new BadRequestException(
        `Hit '${hitId}' is from an earlier guarantee that was reset when he paid ₹499 again; it no longer counts`,
      );
    }

    let role = actorRole;
    if (!role) {
      const actorStaff = await this.prisma.staff.findUnique({ where: { id: actorId }, select: { role: true } });
      role = actorStaff?.role;
    }
    if (role === 'team_lead') {
      await this.assertTeamLeadMayReverseHit(hit, actorId, reversalReason.trim());
    }
    // Owner, 26 Dec 2026: an agent can take back only the manual hit he pressed himself, and only on the same day.
    const isSelfUndo = role === 'call_agent' || role === 'field_agent';
    if (isSelfUndo) {
      const ownManualHitToday =
        hit.recordedBy === actorId &&
        isManualHitNote(hit.note) &&
        istDay(hit.recordedAt) === istDay(new Date());
      if (!ownManualHitToday) {
        throw new ForbiddenException('You can undo only a manual hit you added yourself, and only on the same day. Ask your Team Lead.');
      }
      // Owner, 28 Dec 2026: a forfeited profile is brought back by a Team Lead or above.
      if (hit.jobSeeker.status === 'deactivated') {
        throw new ForbiddenException('This profile is forfeited: only a Team Lead or above can undo the hit');
      }
    }

    const now = new Date();
    const policy = await this.getPolicy();

    const result = await this.prisma.$transaction(async (tx) => {
      const updatedHit = await tx.jobSeekerHit.update({
        where: { id: hitId },
        data: {
          reversedAt: now,
          reversedByStaffId: actorId,
          reversalReason: reversalReason.trim(),
        },
      });

      const newHitCount = Math.max(0, hit.jobSeeker.hitCount - 1);

      const wasDeactivated = hit.jobSeeker.status === 'deactivated';
      const shouldReactivate = wasDeactivated && newHitCount < policy.maxHits;
      // Back to what he was before the hits switched him off (a person who had not paid does not come back "active").
      const lastOff = shouldReactivate && typeof tx.statusHistory?.findFirst === 'function'
        ? await tx.statusHistory.findFirst({ where: { subjectType: 'job_seeker', subjectId: hit.jobSeekerId, toStatus: 'deactivated' }, orderBy: { changedAt: 'desc' }, select: { fromStatus: true } })
        : null;
      const newStatus = shouldReactivate ? (lastOff?.fromStatus ?? 'active') : hit.jobSeeker.status;

      const updatedJobSeeker = await tx.jobSeeker.update({
        where: { id: hit.jobSeekerId },
        data: {
          hitCount: newHitCount,
          status: newStatus,
        },
        include: { trades: true, identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 } },
      });

      if (hit.jobSeeker.status !== newStatus) {
        await recordStatusChange(tx, {
          subjectType: 'job_seeker',
          subjectId: hit.jobSeeker.id,
          fromStatus: hit.jobSeeker.status,
          toStatus: newStatus,
          changedByStaffId: actorId,
          reason: 'hit_reversed',
          changedAt: now,
        });
      }

      await this.auditService.log({
        actorId,
        action: 'job_seeker.hit_reversed',
        entityType: 'job_seeker_hit',
        entityCode: hit.id,
        before: {
          reversedAt: null,
          hitCount: hit.jobSeeker.hitCount,
          status: hit.jobSeeker.status,
        },
        after: {
          reversedAt: now,
          reversedByStaffId: actorId,
          reversalReason: reversalReason.trim(),
          hitCount: newHitCount,
          status: newStatus,
        },
        city: hit.jobSeeker.city,
      }, tx);

      return { updatedHit, updatedJobSeeker: withCurrentJobSeekerFields(updatedJobSeeker) };
    });

    if (this.reviewFlagService && !isSelfUndo) {
      await this.reviewFlagService.raise({
        kind: 'hit_reversed',
        subjectType: 'job_seeker_hit',
        subjectId: hit.id,
        raisedForStaffId: actorId,
        details: {
          jobSeekerId: hit.jobSeeker.id,
          jobSeekerCode: hit.jobSeeker.code,
          reversalReason: reversalReason.trim(),
          originalReason: hit.reason,
          reversedByStaffId: actorId,
          reversedByRole: actorRole,
        },
      });
    }

    return {
      ...result.updatedHit,
      reason: normalizeHitReason(result.updatedHit.reason),
      jobSeeker: result.updatedJobSeeker,
    };
  }

  /**
   * Master Guide: a Team Lead handles hit removals for their own team, and a third hit
   * removal on one job seeker goes to the Manager. "Own team" is the team of the staff
   * member who registered the job seeker (or the Team Lead themself).
   */
  private async assertTeamLeadMayReverseHit(
    hit: { id: string; reason: string; jobSeekerId: string; jobSeeker: { id: string; code: string; registeredByStaffId: string | null } },
    teamLeadId: string,
    reversalReason: string,
  ) {
    // The shared own-team definition (OwnTeam).
    const ownTeam = await new OwnTeam(this.prisma).includes(teamLeadId, hit.jobSeeker.registeredByStaffId);
    if (!ownTeam) {
      throw new ForbiddenException('Team Leads may reverse hits only for job seekers handled by their own team');
    }

    const earlierReversals = await this.prisma.jobSeekerHit.count({
      where: { jobSeekerId: hit.jobSeekerId, reversedAt: { not: null } },
    });
    if (earlierReversals < 2) return;

    const teamLead = await this.prisma.staff.findUnique({ where: { id: teamLeadId }, select: { reportsToId: true } });
    let flagCode: string | null = null;
    if (this.reviewFlagService) {
      const open = await this.prisma.reviewFlag.findFirst({
        where: { kind: 'hit_reversal_needs_manager', subjectType: 'job_seeker_hit', subjectId: hit.id, status: 'open' },
        select: { code: true },
      });
      flagCode = open?.code ?? (await this.reviewFlagService.raise({
        kind: 'hit_reversal_needs_manager',
        subjectType: 'job_seeker_hit',
        subjectId: hit.id,
        raisedForStaffId: teamLeadId,
        details: {
          jobSeekerId: hit.jobSeeker.id,
          jobSeekerCode: hit.jobSeeker.code,
          originalReason: hit.reason,
          requestedByStaffId: teamLeadId,
          managerStaffId: teamLead?.reportsToId ?? null,
          reversalReason,
          earlierReversals,
        },
      })).code;
    }
    throw new ForbiddenException(
      `This would be hit removal number ${earlierReversals + 1} for job seeker ${hit.jobSeeker.code}: a third hit removal goes to the Manager` +
        (flagCode ? ` (request ${flagCode} sent)` : ''),
    );
  }

  async getHit(hitId: string) {
    const hit = await this.prisma.jobSeekerHit.findUnique({
      where: { id: hitId },
    });
    if (!hit) {
      throw new NotFoundException(`Job seeker hit '${hitId}' not found`);
    }
    return {
      ...hit,
      reason: normalizeHitReason(hit.reason),
    };
  }

  async listHits(jobSeekerId: string) {
    const hits = await this.prisma.jobSeekerHit.findMany({
      where: { jobSeekerId },
      orderBy: { recordedAt: 'desc' },
    });
    const staffIds = [...new Set(hits.map((h) => h.recordedBy).filter((id) => id && id !== 'system'))];
    const staff = staffIds.length
      ? await this.prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { id: true, code: true, name: true } })
      : [];
    const byId = new Map(staff.map((s) => [s.id, s]));
    return hits.map((h) => {
      const manual = isManualHitNote(h.note);
      const who = byId.get(h.recordedBy);
      return {
        ...h,
        reason: normalizeHitReason(h.reason),
        manual,
        note: manual ? (h.note ?? '').slice(MANUAL_HIT_NOTE_PREFIX.length) : h.note,
        recordedByCode: who?.code ?? null,
        recordedByName: who?.name ?? null,
      };
    });
  }
}

export const MANUAL_HIT_ROLES = ['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'] as const;
export const MANUAL_HIT_REASONS = ['no_pickup', 'offer_declined', 'offer_no_reply', 'interview_no_show'] as const;
export const MANUAL_HIT_NOTE_MIN = 5;
/** A manual hit is marked by this note prefix (no schema change). */
export const MANUAL_HIT_NOTE_PREFIX = '[manual] ';
export function isManualHitNote(note: string | null | undefined): boolean {
  return typeof note === 'string' && note.startsWith(MANUAL_HIT_NOTE_PREFIX);
}
function istDay(d: Date): string {
  return new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/** Which of his links it was (owner, 20 Dec 2026): the free registration link, the payment link, or one with both. */
export function latestLinkKind(metadata: unknown): 'registration' | 'payment' | 'full' {
  const m = metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>) : {};
  if (m.registrationOnly === true) return 'registration';
  if (m.issuedTo === 'payment_link') return 'payment';
  return 'full';
}

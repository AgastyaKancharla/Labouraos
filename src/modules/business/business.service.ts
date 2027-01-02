import { noCodeGateOn, numberCheckOff } from '../../common/number-proof/no-code-proof';
import { VACANCY_EXTRAS } from '../vacancy/vacancy.constants';
import { cityOfPincode, placeCoordinates } from '../../common/geo/pincode-place';
import { NumberProofService } from '../../common/number-proof/number-proof.service';
import { attachFormProof, formProofAnswer, phoneFromPrefill, resolveFormProof } from '../../common/number-proof/form-proof';
import type { FormProof } from '../../common/number-proof/form-proof';
import { codedError } from '../../common/http/coded-error';
import { BUSINESS_TYPE_OTHER_MAX, OTHER_BUSINESS_TYPE } from './business-types';
import { PRODUCT_LANGUAGE } from '../../common/language/english-only';
import { OwnTeam, businessesOwnedBy } from '../../common/rbac/own-team';
import { managerRecordWheres, managerSeesRecord } from '../../common/rbac/manager-scope';
import { ZONE_ADDRESS_FIELDS, zoneForBusiness } from '../trade/minimum-wage';
import { assertNotBanned, businessIdFingerprint } from '../conduct/permanent-ban.check';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { isStoreReviewPhone, storeReviewName } from '../../common/otp/store-review-login';
import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';
import { AuditService } from '../../common/audit/audit.service';
import { saveFirstHireChoice } from '../first-hire/first-hire-choice';
import { OtpService } from '../../common/otp/otp.service';
import { clearDraftAfterSubmit, consumeDraftPhoneCheck, draftPhoneCheckHolds } from '../registration-draft/registration-draft.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { FieldVisitService } from '../field-visit/field-visit.service';
import {
  calculateHaversineDistanceMeters,
  DEFAULT_GEOFENCE_RADIUS_METERS,
} from '../../common/geo/geo.util';
import { CreateBusinessDto, RecordVisitDto } from './dto/create-business.dto';
import { assertNoRawAadhaar } from '../job-seeker/job-seeker.validator';
import {
  BUSINESS_CONTACT_ROLES,
  BUSINESS_TYPES,
  EMPLOYEE_COUNT_BANDS,
  HIRING_FREQUENCIES,
  YEARS_RUNNING_BANDS,
  isVerificationVisitPurpose,
} from './business.constants';
import { HEARD_FROM_VALUES } from '../job-seeker/job-seeker.validator';
import { mobileLookupValues, optionalIndianMobile, requireIndianMobile } from '../../common/phone/indian-mobile';
import { TradeService } from '../trade/trade.service';
import { sendPhoneChangedNotice } from '../../common/phone/phone-change-notice';
import { moveCustomerAccountWithRecord } from '../../common/customer-auth/customer-phone-follow';
import { MessagingService } from '../message/messaging.service';
import { GST_LOOKUP_PROVIDER, GstLookupProvider } from './gst-lookup.provider';
import { BUSINESS_PHOTO_STORAGE, BusinessPhotoStorage } from './storefront-photo.storage';
import { PricingService } from '../pricing/pricing.service';
import { BusinessClock } from './business-clock';
import { BusinessVerificationService } from './business-verification.service';
import { EditPolicyService, EditActor, pickEditableFields } from '../../common/edit-policy/edit-policy.service';
import { AnonymisationService } from '../../common/anonymisation/anonymisation.service';
import { AgentViewer, agentViewerFor, businessForViewer } from './business-agent-view';
import { areaAutoFillMaxMeters, areaRequiredError, DEFAULT_AREA_AUTO_FILL_MAX_METERS } from './area-auto-fill';
import { recordFullNumberSearch } from '../../common/phone/full-number-search';
import { ownerVisitOtpPurpose } from '../../common/otp/bound-otp-purposes';
import { MapsLinkService } from '../maps-link/maps-link.service';
import { isHouseholdBusiness } from './business-auto-check.service';
import { quickOnboardingOn } from './quick-onboarding';
import { proofFormatError } from './business-proofs';
import { parseOtherLicences } from './other-licences';
import { shopAddressFrom } from './shop-address';

/**
 * The only columns PATCH /businesses/:id writes (security AC-1). Not here, on
 * purpose: phoneVerified; GST, licence, shop-establishment, Udyam, PAN and FSSAI
 * numbers and their check results (verification, and ban fingerprints); the
 * storefront photo; the location pin and geofence flag (the verification visit);
 * documents and verification status; the account agent and lead creator;
 * in-person onboarding; pause and suspension fields; anonymisation; every
 * relation. A phone change needs an OTP on the new number.
 */
export const ALLOWED_BUSINESS_UPDATE_FIELDS: ReadonlySet<string> = new Set([
  'name',
  'phone',
  'address',
  'legalName',
  'ownerName',
  'additionalContactName',
  'additionalContactPhone',
  'familyName',
  'contactRole',
  'contactWhatsAppPhone',
  'businessType',
  'businessTypeOther',
  'employeeCountBand',
  'employeeCount',
  'staffNeeded',
  'yearsInOperation',
  'yearsInOperationBand',
  'hiringFrequency',
  'openingTime',
  'closingTime',
  'workingDays',
  'shopNumber',
  'street',
  'landmark',
  'pincode',
  'locality',
  'billingName',
  'billingAddress',
  'billingEmail',
  'heardFrom',
]);

@Injectable()
export class BusinessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idService: IdService,
    private readonly auditService: AuditService,
    private readonly otpService: OtpService,
    private readonly reviewFlagService: ReviewFlagService,
    private readonly pricingService: PricingService,
    private readonly clock: BusinessClock,
    private readonly verificationService: BusinessVerificationService,
    @Inject(GST_LOOKUP_PROVIDER) private readonly gstLookup: GstLookupProvider,
    @Inject(BUSINESS_PHOTO_STORAGE) private readonly photoStorage: BusinessPhotoStorage,
    private readonly editPolicyService: EditPolicyService,
    private readonly anonymisationService: AnonymisationService,
    private readonly tradeService: TradeService,
    @Optional() private readonly fieldVisits?: FieldVisitService,
    @Optional() private readonly messaging?: MessagingService,
    @Optional() private readonly mapsLinks?: MapsLinkService,
    // Number proof instead of a code (NO_CODE_PROOF); when absent (hand-built specs) it is made from the database service.
    @Optional() private readonly numberProof?: NumberProofService,
  ) {}

  private proofService(): NumberProofService {
    return this.numberProof ?? new NumberProofService(this.prisma, this.auditService);
  }

  async update(id: string, dto: Record<string, unknown>, actor: EditActor | string) {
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
    // Security (AC-1): only the business's own details. Verification, documents,
    // GST/licence numbers (ban fingerprints), the account agent, pause and
    // suspension have their own routes; relations are never written here.
    const updates = pickEditableFields(dto, ALLOWED_BUSINESS_UPDATE_FIELDS, 'business');
    normaliseBusinessPhoneFields(updates);
    if ('name' in updates && (typeof updates.name !== 'string' || !updates.name.trim())) {
      throw new BadRequestException('Business name is required');
    }

    const { record, diff } = await this.editPolicyService.assertCanEdit({
      actor: editActor,
      entityType: 'business',
      entityId: id,
      updates,
      reason,
    });

    if (!diff || !diff.hasChange) {
      return record;
    }

    // Like a job seeker: the owner's new mobile number is checked by OTP on that number.
    let phoneChange: { otpRequestId: string; phone: string } | null = null;
    if (diff.changedFields.includes('phone')) {
      const newPhone = updates.phone as string;
      const otpRequestId = typeof dto.phoneOtpRequestId === 'string' ? dto.phoneOtpRequestId
        : typeof dto.otpRequestId === 'string' ? dto.otpRequestId : null;
      if (!otpRequestId) {
        throw new BadRequestException('Changing the mobile number needs an OTP check on the new number: send an OTP to it and pass phoneOtpRequestId');
      }
      if (!(await this.otpService.isVerified(otpRequestId, newPhone, 'business_contact'))) {
        throw new BadRequestException('The new mobile number must pass OTP verification before it is saved');
      }
      const taken = await this.prisma.business.findFirst({
        where: { phone: { in: mobileLookupValues(newPhone) }, id: { not: record.id as string } },
        select: { id: true, code: true },
      });
      if (taken) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          message: 'Already registered — open it. A business with this mobile number already exists',
          existingBusinessCode: taken.code,
        });
      }
      // D11: a permanently banned phone never comes back through an edit either.
      await assertNotBanned(this.prisma, { phone: newPhone });
      phoneChange = { otpRequestId, phone: newPhone };
    }
    if (phoneChange && !(await this.otpService.consumeVerified(phoneChange.otpRequestId, phoneChange.phone, 'business_contact'))) {
      throw new BadRequestException('This verified OTP request has already been used or expired');
    }

    const data: Record<string, unknown> = {};
    for (const key of diff.changedFields) {
      data[key] = updates[key];
    }
    // Rev 193: a zone worked out from the address follows an address edit; a zone office staff set is kept.
    if (record.minimumWageZoneSource !== 'staff' && diff.changedFields.some((field) => ZONE_ADDRESS_FIELDS.includes(field))) {
      const merged = { ...record, ...data } as Record<string, string | null | undefined>;
      const zone = zoneForBusiness(merged).zone;
      if (zone !== record.minimumWageZone) data.minimumWageZone = zone;
    }

    const updated = await this.prisma.business.update({
      where: { id: record.id as string },
      data: phoneChange ? { ...data, phoneVerified: true } : data,
    });
    if (phoneChange) {
      await this.auditService.log({
        actorId: editActor.id,
        action: 'business.phone_changed',
        entityType: 'business',
        entityCode: updated.code,
        after: { phoneVerifiedByOtp: true },
        changedFields: ['phoneVerified'],
        reason: reason ?? 'Mobile number changed after OTP on the new number',
        city: updated.city,
      });
      // M3: the old number is told.
      await sendPhoneChangedNotice(this.messaging, { subjectType: 'business', subjectId: updated.id, code: updated.code, oldPhone: record.phone as string, newPhone: phoneChange.phone });
      // 6 Dec 2026: the owner's Laboura app account on the old number moves with the record (lost old SIM).
      await moveCustomerAccountWithRecord(this.prisma, this.auditService, { subjectType: 'business', subjectId: updated.id, subjectCode: updated.code, oldPhone: record.phone as string, newPhone: phoneChange.phone, actorId: editActor.id, now: this.clock.now(), messaging: this.messaging });
    }

    await this.editPolicyService.logEdit({
      actorId: editActor.id,
      entityType: 'business',
      entityCode: record.code as string,
      diff,
      reason,
      city: record.city as string | undefined,
    });

    return updated;
  }

  /**
   * The nearest active area (Areas table, managed by the CEO and Managers)
   * to a map pin whose centre is within `maxMeters` (C-Pricing, 1 km by
   * default); null when none is that close.
   */
  async nearestAreaName(latitude: number, longitude: number, maxMeters: number = DEFAULT_AREA_AUTO_FILL_MAX_METERS): Promise<string | null> {
    const areas = await this.prisma.area.findMany({
      where: { active: true, mergedIntoId: null, latitude: { not: null }, longitude: { not: null } },
      select: { name: true, latitude: true, longitude: true },
    });
    let best: { name: string; meters: number } | null = null;
    for (const area of areas) {
      const meters = calculateHaversineDistanceMeters(latitude, longitude, area.latitude!, area.longitude!);
      if (meters <= maxMeters && (!best || meters < best.meters)) best = { name: area.name, meters };
    }
    return best?.name ?? null;
  }

  /**
   * Registers a business (a lead until the verification visit). Staff pass their
   * id. The customer app passes `options.selfRegisteredByAccountId` instead: the
   * same validation, OTP, duplicate and document checks run, with no registering
   * agent, no visit or selfie, no branches (each needs its own OTP) and lead
   * channel "laboura_app" (customer app proposal 2.2, 5.3).
   */
  /** Owner, 19 Dec 2026: the fee plan the agent picked on the form, saved with the business (the link never asks the owner). */
  async setFirstHirePlanFromForm(businessId: string, plan: unknown, actorId: string): Promise<void> {
    await saveFirstHireChoice(this.prisma, { log: (entry) => this.auditService.log(entry as unknown as Parameters<AuditService['log']>[0]) }, businessId, plan, actorId, this.clock.now(), 'staff on the business form');
  }

  async create(dtoIn: CreateBusinessDto, actorId: string, options: { selfRegisteredByAccountId?: string; phoneCheck?: 'otp' | 'pin'; phoneProven?: boolean; registeredForStaffId?: string | null; fieldAgentId?: string | null; jobsOpenedByApp?: boolean } = {}) {
    // A form opened from a call carries the server's 30-minute reference instead of the number (NO_CODE_PROOF, agent forms only).
    const dto: CreateBusinessDto = noCodeGateOn('agent_form') && !options.selfRegisteredByAccountId && !(dtoIn.phone ?? dtoIn.mobileNumber) && dtoIn.phonePrefillRef
      ? { ...dtoIn, phone: phoneFromPrefill(dtoIn.phonePrefillRef, actorId) }
      : dtoIn;
    // PIN sign-in (owner, 10 Dec 2026): only the customer app's own sign-up, number not checked by a code.
    const byPin = options.phoneCheck === 'pin' && Boolean(options.selfRegisteredByAccountId);
    assertNoRawAadhaar(dto);
    const selfAccountId = options.selfRegisteredByAccountId;
    if (selfAccountId && (dto.fieldVisitId || dto.visit || dto.selfieUrl || dto.selfieHash || dto.visitLatitude !== undefined
      || dto.visitLongitude !== undefined || dto.businessLatitude !== undefined || (dto.branches?.length ?? 0) > 0)) {
      throw new BadRequestException('A business registering itself in the app cannot send a visit, a selfie or branches');
    }

    if (!dto.name || typeof dto.name !== 'string' || !dto.name.trim()) {
      throw new BadRequestException('Name is required');
    }

    const typedPhone = (dto.phone ?? dto.mobileNumber)?.trim();
    if (!typedPhone) {
      throw new BadRequestException('Mobile number is required');
    }
    const phone = requireIndianMobile(typedPhone, 'phone');
    const contactWhatsAppPhone = optionalIndianMobile(dto.contactWhatsAppPhone, 'contactWhatsAppPhone') ?? null;

    const contactName = (dto.contactPersonName ?? dto.additionalContactName ?? dto.contactPerson ?? dto.ownerName)?.trim();
    if (!contactName) throw new BadRequestException('Contact person name is required');
    if (!dto.contactPersonRole || !(BUSINESS_CONTACT_ROLES as readonly string[]).includes(dto.contactPersonRole)) {
      throw new BadRequestException('Contact person role must be owner, manager, hr, supervisor or other');
    }

    // NO_CODE_PROOF, gate agent_form (owner, 13 Dec 2026): an agent's form carries the number proof, not a code.
    const byProof = !byPin && !selfAccountId && noCodeGateOn('agent_form');
    if (!dto.otpRequestId && !byPin && !byProof) {
      throw new BadRequestException(
        'otpRequestId is required: mobile number must pass OTP verification',
      );
    }

    // 21 Nov (rev 204): a resumed call-agent draft whose mobile was checked by OTP keeps that check.
    const viaDraft = !byPin && !byProof && !options.selfRegisteredByAccountId && await draftPhoneCheckHolds(this.prisma, actorId, dto.otpRequestId!, 'business', phone);
    // With number proof the server finds the proof again here (their Hi, or the agent's own answered call).
    const proofFound: FormProof | null = byProof
      ? await resolveFormProof(this.proofService(), { staffId: actorId, phone, whatsappPhone: contactWhatsAppPhone, proofMethod: dto.proofMethod })
      : null;
    const isVerified = byPin || viaDraft || proofFound !== null || (byProof && numberCheckOff()) || (await this.otpService.isVerified(dto.otpRequestId!, phone));
    if (!isVerified) {
      throw new BadRequestException(
        'Mobile number must pass OTP verification before registration',
      );
    }

    const existing = await this.prisma.business.findFirst({
      where: { phone: { in: mobileLookupValues(phone) } },
    });
    if (existing) {
      // Security L1: the 409 tells a staff member the number is ours: a full-number search (audited, 30 an hour).
      if (!options.selfRegisteredByAccountId) {
        await recordFullNumberSearch(this.prisma, this.auditService, { id: actorId }, 'business_create', phone);
      }
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: 'Already registered — open it. A business with this mobile number already exists',
        existingBusinessCode: existing.code,
        matchedOn: ['phone'],
      });
    }

    const staff = selfAccountId ? null : await this.prisma.staff.findUnique({
      where: { id: actorId },
    });
    if (!staff && !selfAccountId) {
      throw new NotFoundException(`Staff '${actorId}' not found`);
    }
    // The staff member who registers it, or nobody (self-registered in the app).
    const staffId = staff?.id ?? null;
    const auditActorId = staff?.id ?? `customer:${selfAccountId}`;
    const fieldVisitId = dto.fieldVisitId?.trim() || null;
    if (fieldVisitId && staff) {
      if (!this.fieldVisits) throw new BadRequestException('Shop visits are not available');
      await this.fieldVisits.assertCanRegisterFrom(staff.id, fieldVisitId);
    }

    const businessType = dto.businessType?.trim() || null;
    if (businessType && !(BUSINESS_TYPES as readonly string[]).includes(businessType)) {
      throw new BadRequestException('businessType is not one of the allowed business types');
    }
    // 22 Nov (rev 208): "Other" always says what the type is (required from staff: Field and the consoles).
    const businessTypeOther = businessType === OTHER_BUSINESS_TYPE ? (dto.businessTypeOther?.trim().slice(0, BUSINESS_TYPE_OTHER_MAX) || null) : null;
    if (businessType === OTHER_BUSINESS_TYPE && staff && !businessTypeOther) {
      throw codedError(HttpStatus.BAD_REQUEST, 'BUSINESS_TYPE_OTHER_REQUIRED', 'Type what kind of business it is (Other)');
    }

    const isHousehold = businessType === 'household';
    if (isHousehold && !dto.familyName?.trim()) {
      throw new BadRequestException('Household businesses require a familyName');
    }
    this.assertOptionalValue(dto.employeeCountBand, EMPLOYEE_COUNT_BANDS, 'employeeCountBand');
    this.assertOptionalValue(dto.yearsInOperationBand, YEARS_RUNNING_BANDS, 'yearsInOperationBand');
    this.assertOptionalValue(dto.hiringFrequency, HIRING_FREQUENCIES, 'hiringFrequency');
    this.assertOptionalValue(dto.heardFrom, HEARD_FROM_VALUES, 'heardFrom');
    this.assertOptionalTime(dto.openingTime, 'openingTime');
    this.assertOptionalTime(dto.closingTime, 'closingTime');
    this.assertOptionalPincode(dto.pincode);
    this.assertOptionalEmail(dto.billingEmail);
    this.assertWorkingDays(dto.workingDays);

    // 26 Nov: drug licence, KPME, excise, PSARA, contract labour, factory, PESO (all optional).
    const otherLicences = parseOtherLicences(dto.otherLicences);
    const suppliedDocuments = [
      dto.gstNumber, dto.licenceNumber, dto.shopEstablishmentNumber, dto.udyamNumber, dto.pan, dto.fssaiNumber,
      ...otherLicences.map((l) => l.number),
    ];
    if ((isHousehold || dto.noDocuments === true) && suppliedDocuments.some((value) => value?.trim())) {
      throw new BadRequestException(isHousehold
        ? 'Household businesses cannot provide GST or licence documents'
        : 'A no-documents business cannot include GST or licence numbers');
    }

    const branchNames = new Set<string>();
    const seenPhones = new Set<string>([phone]);
    const seenOtps = new Set<string>(dto.otpRequestId ? [dto.otpRequestId] : []);
    const branchProofs: FormProof[] = [];
    for (const [branchIndex, branch] of (dto.branches ?? []).entries()) {
      if (!branch.name?.trim() || !branch.contactPersonName?.trim() ||
          !(BUSINESS_CONTACT_ROLES as readonly string[]).includes(branch.contactPersonRole) ||
          !branch.contactPersonPhone?.trim() || (!branch.otpRequestId && !byProof)) {
        throw new BadRequestException('Each branch requires a name, contact name, role and OTP-verified mobile');
      }
      this.assertOptionalPincode(branch.pincode);
      const branchPhone = requireIndianMobile(branch.contactPersonPhone, 'branches.contactPersonPhone');
      branch.contactPersonPhone = branchPhone;
      branch.contactWhatsAppPhone = optionalIndianMobile(branch.contactWhatsAppPhone, 'branches.contactWhatsAppPhone') ?? undefined;
      if (seenPhones.has(branchPhone)) throw new BadRequestException('Each contact mobile must be different');
      seenPhones.add(branchPhone);
      if (branchNames.has(branch.name.trim())) throw new BadRequestException('Branch names must be unique on one business');
      branchNames.add(branch.name.trim());
      if (byProof) {
        // Each branch contact is proved on its own (their Hi, or the agent's own answered call to that contact).
        const branchProof = await resolveFormProof(this.proofService(), {
          staffId: actorId,
          phone: branchPhone,
          whatsappPhone: branch.contactWhatsAppPhone,
          proofMethod: branch.proofMethod,
          field: `branches[${branchIndex}].proofMethod`,
        });
        // NUMBER_CHECK=off: no proof for a branch contact either.
        if (branchProof) branchProofs.push(branchProof);
        continue;
      }
      if (seenOtps.has(branch.otpRequestId!)) throw new BadRequestException('Each contact needs its own verified OTP');
      seenOtps.add(branch.otpRequestId!);
      if (!(await this.otpService.isVerified(branch.otpRequestId!, branch.contactPersonPhone.trim()))) {
        throw new BadRequestException('Branch contact mobile must pass OTP verification');
      }
    }
    for (const row of dto.staffNeededRows ?? []) {
      if (!row.trade?.trim() || !Number.isSafeInteger(row.headcount) || row.headcount < 1 ||
          !Number.isSafeInteger(row.salaryMinPaise) || row.salaryMinPaise <= 0 ||
          !Number.isSafeInteger(row.salaryMaxPaise) || row.salaryMaxPaise < row.salaryMinPaise ||
          !row.shift?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(row.startDate ?? '') ||
          !Number.isFinite(new Date(`${row.startDate}T00:00:00.000Z`).getTime())) {
        throw new BadRequestException('Each staff-needed row requires trade, headcount, salary range, shift and valid start date');
      }
      if (row.salaryPeriod && row.salaryPeriod !== 'monthly' && row.salaryPeriod !== 'daily') {
        throw new BadRequestException('salaryPeriod must be monthly or daily');
      }
      if (row.experienceRequiredYears !== undefined && row.experienceRequiredYears !== null &&
          (!Number.isSafeInteger(row.experienceRequiredYears) || row.experienceRequiredYears < 0 || row.experienceRequiredYears > 50)) {
        throw new BadRequestException('experienceRequiredYears must be a whole number of years from 0 to 50');
      }
      if (row.branchName?.trim() && !branchNames.has(row.branchName.trim())) {
        throw new BadRequestException('staff-needed branchName must match a branch in this registration');
      }
      // Owner, 21 Dec 2026: "what they provide" (food, stay…) on the business form, the same list as Add vacancy.
      if (row.extras !== undefined && (!Array.isArray(row.extras) ||
          row.extras.some((x) => typeof x !== 'string' || !(VACANCY_EXTRAS as readonly string[]).includes(x)))) {
        throw new BadRequestException(`staff-needed extras must be from: ${VACANCY_EXTRAS.join(', ')}`);
      }
    }

    // Guide, forms: every registration records how they heard about Laboura.
    if (!dto.heardFrom?.trim()) {
      throw new BadRequestException(`heardFrom is required: how they heard about Laboura (${HEARD_FROM_VALUES.join(', ')})`);
    }
    let locality = dto.locality?.trim() || null;
    const hideDocuments = isHousehold || dto.noDocuments === true;
    const gstNumber = hideDocuments ? null : (dto.gstNumber?.trim() || null);
    const registrationNumbers = hideDocuments ? [] : [
      gstNumber, dto.licenceNumber, dto.shopEstablishmentNumber, dto.udyamNumber, dto.pan, dto.fssaiNumber,
      ...otherLicences.map((l) => l.number),
    ].map((value) => value?.trim()).filter((value): value is string => Boolean(value));
    const documentsStatus = registrationNumbers.length > 0 ? 'documented' : 'no_documents';

    let gstLookupData: { gstVerified: boolean; gstLegalName: string | null; gstStatus: string; gstCheckedAt: Date } | null = null;
    if (gstNumber) {
      try {
        const result = await this.gstLookup.lookup(gstNumber);
        gstLookupData = {
          gstVerified: result.verified,
          gstLegalName: result.legalName,
          gstStatus: result.status,
          gstCheckedAt: new Date(),
        };
      } catch {
        gstLookupData = {
          gstVerified: false,
          gstLegalName: null,
          gstStatus: 'lookup_failed',
          gstCheckedAt: new Date(),
        };
      }
    }

    const selfieHash = dto.visit?.selfieHash?.trim() || dto.selfieHash?.trim() || null;
    const selfieUrl = dto.visit?.selfieUrl?.trim() || dto.selfieUrl?.trim() || null;

    if (selfieHash) {
      const duplicateInVisit = await this.prisma.businessVisit.findFirst({
        where: { selfieHash },
      });
      if (duplicateInVisit) {
        throw new BadRequestException(
          'Duplicate selfie detected: image hash already used for another business record',
        );
      }
    }

    const businessLat = dto.businessLatitude ?? (dto.visit || dto.visitLatitude !== undefined ? dto.latitude : dto.latitude);
    const businessLon = dto.businessLongitude ?? (dto.visit || dto.visitLongitude !== undefined ? dto.longitude : dto.longitude);

    const visitLat = dto.visit?.latitude ?? dto.visitLatitude ?? (dto.businessLatitude !== undefined ? dto.latitude : undefined);
    const visitLon = dto.visit?.longitude ?? dto.visitLongitude ?? (dto.businessLongitude !== undefined ? dto.longitude : undefined);

    let geofenceFlag = false;
    const radiusMeters =
      Number(process.env.GEOFENCE_RADIUS_METERS) || DEFAULT_GEOFENCE_RADIUS_METERS;

    if (
      typeof businessLat === 'number' &&
      typeof businessLon === 'number' &&
      typeof visitLat === 'number' &&
      typeof visitLon === 'number'
    ) {
      const distance = calculateHaversineDistanceMeters(
        businessLat,
        businessLon,
        visitLat,
        visitLon,
      );
      if (distance > radiusMeters) {
        geofenceFlag = true;
      }
    }

    const policy = await this.pricingService.current();
    const duplicateMatches = await this.findDuplicateMatches({
      name: dto.name.trim(),
      gstNumber,
      licenceNumber: hideDocuments ? null : (dto.licenceNumber?.trim() || null),
      shopEstablishmentNumber: hideDocuments ? null : (dto.shopEstablishmentNumber?.trim() || null),
      udyamNumber: hideDocuments ? null : (dto.udyamNumber?.trim() || null),
      fssaiNumber: hideDocuments ? null : (dto.fssaiNumber?.trim() || null),
      photoHash: null,
      latitude: typeof businessLat === 'number' ? businessLat : (typeof visitLat === 'number' ? visitLat : null),
      longitude: typeof businessLon === 'number' ? businessLon : (typeof visitLon === 'number' ? visitLon : null),
      duplicateRadiusMeters: policy.duplicateBusinessRadiusMeters,
    });
    // Same GST or licence number: refuse before anything is saved and point at the
    // existing business ("Already registered — open it"). A nearby similar name is
    // only flagged for the Team Lead.
    for (const [matchedBusinessId, matchTypes] of duplicateMatches) {
      const documentMatches = [...matchTypes].filter((type) => REGISTRATION_NUMBER_MATCHES.has(type));
      if (documentMatches.length === 0) continue;
      const matched = await this.prisma.business.findUnique({ where: { id: matchedBusinessId }, select: { code: true } });
      if (!matched) continue;
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: 'Already registered — open it. A business with this GST or licence number already exists',
        existingBusinessCode: matched.code,
        matchedOn: documentMatches,
      });
    }
    const latitude = typeof businessLat === 'number' ? businessLat : (typeof visitLat === 'number' ? visitLat : null);
    const longitude = typeof businessLon === 'number' ? businessLon : (typeof visitLon === 'number' ? visitLon : null);
    // Guide (decided 14 Nov): a business's area is filled in from its GPS
    // location — the nearest area whose centre is within 1 km (C-Pricing). If
    // no area is that close, the agent must pick it before saving. Checked
    // before the OTP is used up, so the agent can pick an area and save again.
    if (!locality) {
      const maxMeters = areaAutoFillMaxMeters(policy);
      if (latitude !== null && longitude !== null) {
        locality = await this.nearestAreaName(latitude, longitude, maxMeters);
      }
      if (!locality) throw areaRequiredError(maxMeters);
    }
    const code = await this.idService.generateCode('business');
    const city = dto.city?.trim() || cityOfPincode(dto.pincode) || staff?.city || 'Bengaluru';
    // Owner, 19 Dec 2026 ("remove the set pin completely"): the business keeps only a real pin (GPS at the shop, a sent
    // point), so no visit is ever judged against a guessed one; its vacancies, which matching measures from, take the
    // area's or the PIN code's centre when there is none.
    const vacancyPlace = latitude !== null && longitude !== null
      ? { latitude, longitude }
      : await placeCoordinates(this.prisma, { locality, pincode: dto.pincode ?? null });
    const branchPlaces = new Map<string, { latitude: number; longitude: number } | null>();
    for (const branch of dto.branches ?? []) {
      branchPlaces.set(branch.name.trim(), await placeCoordinates(this.prisma, {
        locality: branch.locality ?? null,
        pincode: branch.pincode ?? null,
        latitude: branch.latitude ?? null,
        longitude: branch.longitude ?? null,
      }));
    }

    // D11 (rev 176): a permanently banned phone, GSTIN or PAN cannot register again.
    await assertNotBanned(this.prisma, {
      phone,
      idFingerprints: [
        ...(dto.gstNumber?.trim() ? [businessIdFingerprint('gstin', dto.gstNumber)] : []),
        ...(dto.pan?.trim() ? [businessIdFingerprint('pan', dto.pan)] : []),
      ],
    });
    const mainConsumed = byPin || proofFound !== null || (byProof && numberCheckOff())
      ? true
      : viaDraft
      ? await consumeDraftPhoneCheck(this.prisma, actorId, 'business', phone)
      : await this.otpService.consumeVerified(dto.otpRequestId!, phone);
    if (!mainConsumed) {
      throw new BadRequestException('This verified OTP request has already been used or expired');
    }
    for (const branch of byProof ? [] : (dto.branches ?? [])) {
      if (!(await this.otpService.consumeVerified(branch.otpRequestId!, branch.contactPersonPhone.trim()))) {
        throw new BadRequestException('Branch contact OTP has already been used or expired');
      }
    }

    // 25 Nov (rev 211, B2): the Maps link proof, read to its pin (no address lookup). A link that
    // cannot be read is kept with no pin: the proof is then not valid and the Team Lead looks.
    const mapsLinkText = dto.mapsLink?.trim().slice(0, 2048) || null;
    const mapsPin = mapsLinkText && this.mapsLinks ? await this.mapsLinks.pinForProof(auditActorId, mapsLinkText) : null;
    const runsFromHome = !isHousehold && !isHouseholdBusiness(businessType) && dto.runsFromHome === true;
    const capturedChannel = !staff ? 'laboura_app' : staff.role === 'field_agent' ? 'field_visit' : 'phone_call';
    // Owner, 21 Dec 2026: a senior's business goes to the picked call agent (follow-up and credit), plus an optional field agent for the shop visit.
    const accountAgent = staff?.role === 'field_agent'
      ? { accountAgentId: staff.id, accountAgentAssignedAt: this.clock.now() }
      : options.fieldAgentId
      ? { accountAgentId: options.fieldAgentId, accountAgentAssignedAt: this.clock.now() }
      : {};
    const created = await this.prisma.$transaction(async (tx) => {
      const savedBusiness = await tx.business.create({
        data: {
          code,
          name: isStoreReviewPhone(phone) ? storeReviewName(dto.name.trim()) : dto.name.trim(),
          storeReview: isStoreReviewPhone(phone),
          // The app's form asks for the parts only: the messages, the bill and the visit need them in one line.
          address: dto.address?.trim() || (staff ? null : shopAddressFrom({ shopNumber: dto.shopNumber, street: dto.street, landmark: dto.landmark, locality, pincode: dto.pincode })),
          phone,
          // NUMBER_CHECK=off: the number was typed, never checked, so it is not marked verified (review, 17 Dec 2026).
          phoneVerified: (!byPin || options.phoneProven === true) && !(byProof && numberCheckOff()),
          city,
          legalName: isHousehold ? null : (dto.legalName?.trim() || null),
          familyName: isHousehold ? dto.familyName!.trim() : null,
          ownerName: dto.ownerName?.trim() || null,
          additionalContactName: contactName,
          additionalContactPhone: phone,
          contactRole: dto.contactPersonRole,
          contactWhatsAppPhone,
          // English only (rev 193): every message to the business is in English.
          contactLanguage: PRODUCT_LANGUAGE,
          businessType,
          businessTypeOther,
          employeeCountBand: dto.employeeCountBand?.trim() || null,
          employeeCount: dto.employeeCount ?? null,
          staffNeeded: [...(dto.staffNeeded ?? []), ...(dto.staffNeededRows ?? []).map((row) => `${row.trade.trim()} x${row.headcount}`)],
          licenceNumber: hideDocuments ? null : (dto.licenceNumber?.trim() || null),
          shopEstablishmentNumber: hideDocuments ? null : (dto.shopEstablishmentNumber?.trim() || null),
          udyamNumber: hideDocuments ? null : (dto.udyamNumber?.trim() || null),
          pan: hideDocuments ? null : (dto.pan?.trim() || null),
          fssaiNumber: hideDocuments ? null : (dto.fssaiNumber?.trim() || null),
          otherLicences: hideDocuments || !otherLicences.length ? Prisma.DbNull : (otherLicences as unknown as Prisma.InputJsonValue),
          gstNumber,
          ...(gstLookupData ?? { gstVerified: null, gstLegalName: null, gstStatus: null, gstCheckedAt: null }),
          yearsInOperation: dto.yearsInOperation ?? null,
          yearsInOperationBand: dto.yearsInOperationBand?.trim() || null,
          hiringFrequency: dto.hiringFrequency?.trim() || null,
          openingTime: dto.openingTime?.trim() || null,
          closingTime: dto.closingTime?.trim() || null,
          workingDays: dto.workingDays?.map((day) => day.trim()) ?? [],
          shopNumber: dto.shopNumber?.trim() || null,
          street: dto.street?.trim() || null,
          landmark: dto.landmark?.trim() || null,
          pincode: dto.pincode?.trim() || null,
          billingName: dto.billingName?.trim() || null,
          billingAddress: dto.billingAddress?.trim() || null,
          billingEmail: dto.billingEmail?.trim() || null,
          heardFrom: dto.heardFrom?.trim() || null,
          documentsStatus,
          verificationStatus: 'lead',
          // One-link onboarding (16 Dec 2026): the owner's journey starts when the business is saved.
          journeyStartedAt: this.clock.now(),
          leadCreatedByStaffId: options.registeredForStaffId ?? staffId,
          leadChannel: capturedChannel,
          ...accountAgent,
          locality,
          // Legal minimum wage zone from the address (rev 193, docs/minimum-wage.md); staff can change it.
          minimumWageZone: zoneForBusiness({
            pincode: dto.pincode, city, address: dto.address, street: dto.street, locality, landmark: dto.landmark,
          }).zone,
          minimumWageZoneSource: 'auto',
          latitude,
          longitude,
          geofenceFlag,
          runsFromHome,
          mapsLink: mapsLinkText,
          mapsLatitude: mapsPin?.latitude ?? null,
          mapsLongitude: mapsPin?.longitude ?? null,
          mapsPlaceName: mapsPin?.placeName?.slice(0, 200) ?? null,
        },
      });
      const branchIds = new Map<string, string>();
      for (const branch of dto.branches ?? []) {
        const savedBranch = await tx.businessBranch.create({ data: {
          businessId: savedBusiness.id,
          name: branch.name.trim(), shopNumber: branch.shopNumber?.trim() || null,
          street: branch.street?.trim() || null, landmark: branch.landmark?.trim() || null,
          address: branch.address?.trim() || null, locality: branch.locality?.trim() || null,
          pincode: branch.pincode?.trim() || null, latitude: branch.latitude ?? null,
          longitude: branch.longitude ?? null, contactPersonName: branch.contactPersonName.trim(),
          contactPersonRole: branch.contactPersonRole, contactPersonPhone: branch.contactPersonPhone.trim(),
          contactWhatsAppPhone: branch.contactWhatsAppPhone?.trim() || null,
          contactLanguage: PRODUCT_LANGUAGE,
        } });
        branchIds.set(branch.name.trim(), savedBranch.id);
      }
      const draftVacancies: Array<{ code: string; headcount: number }> = [];
      const openOnSave = Boolean(staff) && quickOnboardingOn();
      // Paid interviews in the app: the app opens the owner's own jobs itself right after this (checked above all the same).
      for (const row of options.jobsOpenedByApp ? [] : dto.staffNeededRows ?? []) {
        const vacancyCode = await this.idService.generateCode('vacancy', tx);
        const namedBranch = row.branchName?.trim()
          ? (dto.branches ?? []).find((branch) => branch.name.trim() === row.branchName!.trim())
          : undefined;
        const branchId = namedBranch ? branchIds.get(namedBranch.name.trim()) ?? null : null;
        const branchPlace = namedBranch ? branchPlaces.get(namedBranch.name.trim()) ?? null : null;
        const vacancy = await tx.vacancy.create({ data: {
          code: vacancyCode, city, businessId: savedBusiness.id, capturedByStaffId: options.registeredForStaffId ?? staffId,
          branchId,
          tradeSkill: row.trade.trim(), headcount: row.headcount,
          // Owner, 19 Dec 2026: "What do you mean by draft? … no OTP, so that should not be there". A vacancy the agent
          // adds on the form with the owner on the call (or in his shop) is open at once; only the customer app's own
          // vacancies still wait as drafts.
          status: openOnSave ? 'open' : 'draft',
          confirmedAt: openOnSave ? this.clock.now() : null,
          confirmationMethod: openOnSave ? 'agent_form' : null,
          confirmedByName: openOnSave ? dto.contactPersonName?.trim() || null : null,
          confirmedByRole: openOnSave ? dto.contactPersonRole?.trim() || null : null,
          confirmationRecordedByStaffId: openOnSave ? staffId : null,
          salaryMinPaise: row.salaryMinPaise, salaryMaxPaise: row.salaryMaxPaise,
          salaryPeriod: row.salaryPeriod === 'daily' ? 'daily' : 'monthly',
          shift: row.shift.trim(), startDate: new Date(`${row.startDate}T00:00:00.000Z`),
          experienceRequiredYears: typeof row.experienceRequiredYears === 'number' ? row.experienceRequiredYears : null,
          extras: Array.from(new Set(row.extras ?? [])),
          locality: namedBranch?.locality?.trim() || locality,
          latitude: (branchPlace ?? vacancyPlace)?.latitude ?? null,
          longitude: (branchPlace ?? vacancyPlace)?.longitude ?? null,
          capturedChannel,
        } });
        await this.tradeService.recordSuggestion(tx, row.trade.trim(), staffId, 'vacancy', vacancy.id);
        draftVacancies.push({ code: vacancy.code, headcount: row.headcount });
      }
      if (staff && !fieldVisitId && ((visitLat !== undefined && visitLon !== undefined) || selfieUrl || selfieHash || dto.visit)) {
        await tx.businessVisit.create({
          data: {
            businessId: savedBusiness.id,
            staffId: staff.id,
            latitude: typeof visitLat === 'number' ? visitLat : (latitude ?? 0),
            longitude: typeof visitLon === 'number' ? visitLon : (longitude ?? 0),
            selfieUrl,
            selfieHash,
            geofenceFlag,
            visitedAt: dto.visit?.visitedAt
              ? new Date(dto.visit.visitedAt)
              : (dto.visitedAt ? new Date(dto.visitedAt) : new Date()),
          },
        });
      }
      return { business: savedBusiness, draftVacancies };
    });
    const business = created.business;
    // The proofs (the owner's and each branch contact's) are linked to the new business; a Hi chat follows it and the saving agent.
    if (proofFound) await attachFormProof(this.proofService(), proofFound, { subjectType: 'business', subjectId: business.id }, actorId);
    for (const found of branchProofs) await attachFormProof(this.proofService(), found, { subjectType: 'business', subjectId: business.id }, actorId);
    for (const branch of dto.branches ?? []) {
      await this.auditService.log({
        actorId: auditActorId, action: 'business.branch_created', entityType: 'business', entityCode: business.code,
        after: { branchCount: dto.branches?.length ?? 0, role: branch.contactPersonRole },
        changedFields: ['branch.name', 'branch.locality', 'branch.contactPersonRole'],
        city: business.city,
      });
    }
    for (const vacancy of created.draftVacancies) {
      await this.auditService.log({
        actorId: auditActorId, action: 'business.staff_need_draft_created', entityType: 'vacancy', entityCode: vacancy.code,
        after: { businessCode: business.code, headcount: vacancy.headcount, status: staff && quickOnboardingOn() ? 'open' : 'draft' },
        changedFields: ['tradeSkill', 'headcount', 'salaryMinPaise', 'salaryMaxPaise', 'shift', 'startDate', 'status', 'latitude', 'longitude'],
        city,
      });
    }

    if (fieldVisitId && staff && this.fieldVisits) {
      await this.fieldVisits.linkRegisteredBusiness(staff.id, fieldVisitId, business.id);
    }

    if (geofenceFlag) {
      await this.reviewFlagService.raise({
        kind: 'gps_mismatch',
        subjectType: 'business',
        subjectId: business.id,
        raisedForStaffId: staffId,
        details: {
          businessCode: business.code,
          businessLat,
          businessLon,
          visitLat,
          visitLon,
        },
      });
    }

    for (const [matchedBusinessId, matchTypes] of duplicateMatches) {
      await this.raiseDuplicateFlag(business.id, staffId, auditActorId, matchedBusinessId, [...matchTypes]);
    }

    await this.auditService.log({
      actorId: auditActorId,
      action: 'business.created',
      entityType: 'business',
      entityCode: business.code,
      after: {
        businessType: business.businessType,
        documentsStatus: business.documentsStatus,
        verificationStatus: business.verificationStatus,
        leadChannel: business.leadChannel,
        leadCreatedByStaffId: business.leadCreatedByStaffId,
        ...(proofFound ? { numberProofMethod: proofFound.proof.method } : {}),
        ...(business.accountAgentId ? { accountAgentId: business.accountAgentId, accountAgentAssignedAt: business.accountAgentAssignedAt?.toISOString() ?? null } : {}),
        gstVerified: business.gstVerified,
        gstStatus: business.gstStatus,
        ...(geofenceFlag ? { flags: ['GEOFENCE_MISMATCH'] } : {}),
      },
      changedFields: [
        'businessType',
        'documentsStatus',
        'verificationStatus',
        'leadChannel',
        'leadCreatedByStaffId',
        ...(business.accountAgentId ? ['accountAgentId', 'accountAgentAssignedAt'] : []),
        'gstVerified',
        'gstStatus',
        'locality',
        'contactRole',
        'contactWhatsAppPhone',
        'contactLanguage',
        'employeeCountBand',
        'yearsInOperationBand',
        'hiringFrequency',
        'openingTime',
        'closingTime',
        'workingDays',
        'shopNumber',
        'street',
        'landmark',
        'pincode',
        'billingEmail',
        'heardFrom',
        'fssaiNumber',
        'familyName',
        'staffNeeded',
      ],
      city: business.city,
    });
    // 21 Nov (rev 204): the agent's unfinished business form is done.
    if (!options.selfRegisteredByAccountId) await clearDraftAfterSubmit(this.prisma, actorId, 'business');

    const presented = this.presentBusiness(await this.prisma.business.findUniqueOrThrow({
      where: { id: business.id },
      include: { branches: true, vacancies: true },
    }));
    // What the agent's screen shows after saving (method words and, when the link goes to another number, the warning).
    return proofFound
      ? { ...presented, numberProof: { ...formProofAnswer(proofFound), branches: branchProofs.map((found) => formProofAnswer(found)) } }
      : presented;
  }

  async uploadStorefrontPhoto(businessId: string, photo: Buffer, contentType: string, actorId: string) {
    const extensions: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    };
    const extension = extensions[contentType];
    if (!extension || photo.length === 0) {
      throw new BadRequestException('Upload a non-empty JPEG, PNG or WebP storefront photo');
    }
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) throw new NotFoundException(`Business '${businessId}' not found`);
    const actor = await this.prisma.staff.findUnique({ where: { id: actorId } });
    if (!actor) throw new NotFoundException(`Staff '${actorId}' not found`);

    const photoHash = createHash('sha256').update(photo).digest('hex');
    const photoPath = `businesses/${business.id}/storefront/${photoHash}.${extension}`;
    await this.photoStorage.put(photoPath, photo, contentType);
    const updated = await this.prisma.business.update({
      where: { id: business.id },
      data: { storefrontPhotoPath: photoPath, storefrontPhotoHash: photoHash, storefrontPhotoLive: true },
    });

    const policy = await this.pricingService.current();
    const duplicates = await this.findDuplicateMatches({
      name: business.name,
      gstNumber: null,
      licenceNumber: null,
      shopEstablishmentNumber: null,
      udyamNumber: null,
      photoHash,
      latitude: business.latitude,
      longitude: business.longitude,
      duplicateRadiusMeters: policy.duplicateBusinessRadiusMeters,
      excludeBusinessId: business.id,
    });
    for (const [matchedBusinessId, matchTypes] of duplicates) {
      await this.raiseDuplicateFlag(business.id, actor.id, actor.id, matchedBusinessId, [...matchTypes]);
    }

    await this.auditService.log({
      actorId,
      action: 'business.storefront_photo_uploaded',
      entityType: 'business',
      entityCode: business.code,
      before: { storefrontPhotoPath: business.storefrontPhotoPath, storefrontPhotoHash: business.storefrontPhotoHash },
      after: { storefrontPhotoPath: photoPath, storefrontPhotoHash: photoHash, storefrontPhotoLive: true },
      changedFields: ['storefrontPhotoPath', 'storefrontPhotoHash', 'storefrontPhotoLive'],
      city: business.city,
    });
    // The storefront photo may be the last piece of an in-person onboarding (verified by the field visit, 18 Dec 2026).
    const onboarding = await this.verificationService.advanceToPendingTlCheckIfReady(business.id, actorId);
    if (onboarding) {
      return this.prisma.business.findUniqueOrThrow({ where: { id: business.id } });
    }
    return updated;
  }

  /**
   * 25 Nov (rev 211, B2/B3): adds a missing proof — GST, FSSAI, trade licence, Shop and
   * Establishment or Udyam number, or the Google Maps link — then runs the automatic check
   * again. A proof already on file is changed only by a Team Lead, Manager or the CEO (the
   * numbers are ban fingerprints). GSTIN, FSSAI and Udyam must have the right format; a number
   * another business already has is refused ("Already registered — open it").
   */
  async addProofs(businessId: string, body: Record<string, unknown>, actorId: string) {
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business || business.anonymisedAt) throw new NotFoundException(`Business '${businessId}' not found`);
    const actor = await this.prisma.staff.findUnique({ where: { id: actorId }, select: { id: true, role: true } });
    if (!actor) throw new NotFoundException(`Staff '${actorId}' not found`);
    if (isHouseholdBusiness(business.businessType)) throw new BadRequestException('Households have no GST or licence proofs: they keep the verification visit');
    const senior = ['team_lead', 'manager', 'ceo'].includes(actor.role);
    const text = (key: string): string | null | undefined => {
      if (!(key in body)) return undefined;
      const value = body[key];
      if (value === null || value === '') return null;
      if (typeof value !== 'string') throw new BadRequestException(`${key} must be text`);
      return value.trim().slice(0, key === 'mapsLink' ? 2048 : 40) || null;
    };
    const fields = ['gstNumber', 'fssaiNumber', 'licenceNumber', 'shopEstablishmentNumber', 'udyamNumber', 'mapsLink'] as const;
    const unknown = Object.keys(body).filter((key) => !(fields as readonly string[]).includes(key) && key !== 'reason');
    if (unknown.length) throw new BadRequestException(`Only proofs can be added here (not ${unknown.join(', ')})`);
    const next: Partial<Record<(typeof fields)[number], string | null>> = {};
    for (const key of fields) {
      const value = text(key);
      if (value === undefined) continue;
      const current = business[key];
      if ((value ?? '') === (current ?? '')) continue;
      if (current && !senior) throw new ForbiddenException(`${key} is already on file: a Team Lead, Manager or the CEO corrects it`);
      if (value === null && !senior) throw new ForbiddenException('Only a Team Lead, Manager or the CEO removes a proof');
      if (key === 'gstNumber' || key === 'fssaiNumber' || key === 'udyamNumber') {
        const error = proofFormatError(key, value);
        if (error) throw new BadRequestException(error);
      }
      next[key] = value;
    }
    if (!Object.keys(next).length) return this.prisma.business.findUniqueOrThrow({ where: { id: businessId } });
    const policy = await this.pricingService.current();
    const duplicates = await this.findDuplicateMatches({
      name: business.name,
      gstNumber: next.gstNumber ?? null,
      licenceNumber: next.licenceNumber ?? null,
      shopEstablishmentNumber: next.shopEstablishmentNumber ?? null,
      udyamNumber: next.udyamNumber ?? null,
      fssaiNumber: next.fssaiNumber ?? null,
      photoHash: null,
      latitude: null,
      longitude: null,
      duplicateRadiusMeters: policy.duplicateBusinessRadiusMeters,
      excludeBusinessId: business.id,
    });
    for (const [matchedBusinessId, matchTypes] of duplicates) {
      const documentMatches = [...matchTypes].filter((type) => REGISTRATION_NUMBER_MATCHES.has(type));
      if (!documentMatches.length) continue;
      const matched = await this.prisma.business.findUnique({ where: { id: matchedBusinessId }, select: { code: true } });
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: 'Already registered — open it. A business with this GST or licence number already exists',
        existingBusinessCode: matched?.code ?? null,
        matchedOn: documentMatches,
      });
    }
    if (next.gstNumber) await assertNotBanned(this.prisma, { idFingerprints: [businessIdFingerprint('gstin', next.gstNumber)] });
    let mapsPin: { latitude: number; longitude: number; placeName: string | null } | null = null;
    if (next.mapsLink && this.mapsLinks) mapsPin = await this.mapsLinks.pinForProof(actorId, next.mapsLink);
    const merged = { ...business, ...next };
    const documented = [merged.gstNumber, merged.fssaiNumber, merged.licenceNumber, merged.shopEstablishmentNumber, merged.udyamNumber, merged.pan].some((v) => v?.trim());
    let gstLookupData: { gstVerified: boolean; gstLegalName: string | null; gstStatus: string; gstCheckedAt: Date } | null = null;
    if (next.gstNumber) {
      // The mock GST lookup stays (no paid service yet).
      const result = await this.gstLookup.lookup(next.gstNumber).catch(() => null);
      gstLookupData = result
        ? { gstVerified: result.verified, gstLegalName: result.legalName, gstStatus: result.status, gstCheckedAt: this.clock.now() }
        : { gstVerified: false, gstLegalName: null, gstStatus: 'lookup_failed', gstCheckedAt: this.clock.now() };
    }
    await this.prisma.business.update({
      where: { id: businessId },
      data: {
        gstNumber: 'gstNumber' in next ? next.gstNumber : undefined,
        fssaiNumber: 'fssaiNumber' in next ? next.fssaiNumber : undefined,
        licenceNumber: 'licenceNumber' in next ? next.licenceNumber : undefined,
        shopEstablishmentNumber: 'shopEstablishmentNumber' in next ? next.shopEstablishmentNumber : undefined,
        udyamNumber: 'udyamNumber' in next ? next.udyamNumber : undefined,
        mapsLink: 'mapsLink' in next ? next.mapsLink : undefined,
        mapsLatitude: 'mapsLink' in next ? (mapsPin?.latitude ?? null) : undefined,
        mapsLongitude: 'mapsLink' in next ? (mapsPin?.longitude ?? null) : undefined,
        mapsPlaceName: 'mapsLink' in next ? (mapsPin?.placeName?.slice(0, 200) ?? null) : undefined,
        gstVerified: gstLookupData ? gstLookupData.gstVerified : undefined,
        gstLegalName: gstLookupData ? gstLookupData.gstLegalName : undefined,
        gstStatus: gstLookupData ? gstLookupData.gstStatus : undefined,
        gstCheckedAt: gstLookupData ? gstLookupData.gstCheckedAt : undefined,
        documentsStatus: documented ? 'documented' : business.documentsStatus,
      },
    });
    await this.auditService.log({
      actorId,
      action: 'business.proofs_added',
      entityType: 'business',
      entityCode: business.code,
      // Which proofs changed, never the numbers themselves.
      before: Object.fromEntries(Object.keys(next).map((key) => [key, business[key as (typeof fields)[number]] ? 'on file' : 'empty'])),
      after: { ...Object.fromEntries(Object.keys(next).map((key) => [key, next[key as (typeof fields)[number]] ? 'on file' : 'empty'])), mapsPinRead: 'mapsLink' in next ? Boolean(mapsPin) : undefined },
      changedFields: Object.keys(next),
      reason: typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : 'Proof added for the automatic verification',
      city: business.city,
    });
    await this.verificationService.advanceToPendingTlCheckIfReady(business.id, actorId);
    return this.prisma.business.findUniqueOrThrow({ where: { id: businessId } });
  }

  private async findDuplicateMatches(input: {
    name: string;
    gstNumber: string | null;
    licenceNumber: string | null;
    shopEstablishmentNumber: string | null;
    udyamNumber: string | null;
    fssaiNumber?: string | null;
    photoHash: string | null;
    latitude: number | null;
    longitude: number | null;
    duplicateRadiusMeters: number;
    excludeBusinessId?: string;
  }) {
    const candidates = await this.prisma.business.findMany({
      where: { id: input.excludeBusinessId ? { not: input.excludeBusinessId } : undefined },
      select: {
        id: true,
        code: true,
        name: true,
        gstNumber: true,
        licenceNumber: true,
        shopEstablishmentNumber: true,
        udyamNumber: true,
        fssaiNumber: true,
        storefrontPhotoHash: true,
        latitude: true,
        longitude: true,
      },
    });
    const matches = new Map<string, Set<string>>();
    const add = (id: string, matchType: string) => {
      const reasons = matches.get(id) ?? new Set<string>();
      reasons.add(matchType);
      matches.set(id, reasons);
    };
    const normalize = (value: string | null | undefined) => value?.replace(/\s+/g, '').toUpperCase() ?? '';
    const comparisons = [
      ['gstNumber', input.gstNumber, 'gst_number'],
      ['licenceNumber', input.licenceNumber, 'licence_number'],
      ['shopEstablishmentNumber', input.shopEstablishmentNumber, 'shop_establishment_number'],
      ['udyamNumber', input.udyamNumber, 'udyam_number'],
      ['fssaiNumber', input.fssaiNumber ?? null, 'fssai_number'],
      ['storefrontPhotoHash', input.photoHash, 'storefront_photo_hash'],
    ] as const;
    for (const candidate of candidates) {
      for (const [field, value, reason] of comparisons) {
        if (value && normalize(candidate[field]) === normalize(value)) add(candidate.id, reason);
      }
      const existingName = candidate.name.toLowerCase().replace(/\s+/g, '');
      const incomingName = input.name.toLowerCase().replace(/\s+/g, '');
      if (
        existingName && incomingName &&
        (existingName.includes(incomingName) || incomingName.includes(existingName)) &&
        input.latitude !== null && input.longitude !== null &&
        candidate.latitude !== null && candidate.longitude !== null &&
        calculateHaversineDistanceMeters(input.latitude, input.longitude, candidate.latitude, candidate.longitude) <= input.duplicateRadiusMeters
      ) {
        add(candidate.id, 'similar_name_nearby');
      }
    }
    return matches;
  }

  private async raiseDuplicateFlag(businessId: string, raisedForStaffId: string | null, actorId: string, matchedBusinessId: string, matchTypes: string[]) {
    const matched = await this.prisma.business.findUnique({ where: { id: matchedBusinessId }, select: { code: true } });
    if (!matched) return;
    const flag = await this.reviewFlagService.raise({
      kind: 'duplicate_business',
      subjectType: 'business',
      subjectId: businessId,
      raisedForStaffId,
      details: { matchedBusinessCode: matched.code, matchTypes },
    });
    await this.auditService.log({
      actorId,
      action: 'business.duplicate_flag_raised',
      entityType: 'review_flag',
      entityCode: flag.code,
      after: { kind: 'duplicate_business', matchedBusinessCode: matched.code, matchTypes },
      changedFields: ['kind', 'matchedBusinessCode', 'matchTypes'],
    });
  }

  async findAll(actorId: string) {
    const staff = await this.prisma.staff.findUnique({
      where: { id: actorId },
    });
    if (!staff) {
      throw new NotFoundException(`Staff '${actorId}' not found`);
    }

    const where: Prisma.BusinessWhereInput = {};
    if (staff.role === 'team_lead') {
      Object.assign(where, businessesOwnedBy(await new OwnTeam(this.prisma).memberIds(staff.id)));
    } else if (staff.role === 'manager') {
      // His reporting tree's businesses and those with no owner yet (AGENTS.md §7, rev 182).
      Object.assign(where, (await managerRecordWheres(this.prisma, staff.id)).business);
    }

    const rows = await this.prisma.business.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: { vacancies: true, branches: true },
    });
    const viewer = await this.agentViewer(staff.id, staff.role);
    return rows.map((row) => businessForViewer(this.presentBusiness(row), viewer));
  }

  /**
   * M2: who is looking, for the agent view. Field and call agents see full
   * details only of businesses they hold (account agent, lead creator, open
   * verification visit); see business-agent-view.ts.
   */
  private async agentViewer(staffId: string, role: string): Promise<AgentViewer> {
    return agentViewerFor(this.prisma, staffId, role);
  }

  async findById(id: string, actor?: { id: string; role: string }) {
    let business = await this.prisma.business.findUnique({
      where: { id },
      include: { vacancies: true, branches: true, visits: true, agreements: { select: { signedAt: true } } },
    });
    if (!business) {
      business = await this.prisma.business.findUnique({
        where: { code: id },
        include: { vacancies: true, branches: true, visits: true, agreements: { select: { signedAt: true } } },
      });
    }
    if (!business) {
      throw new NotFoundException(`Business '${id}' not found`);
    }
    const accountAgent = business.accountAgentId
      ? await this.prisma.staff.findUnique({ where: { id: business.accountAgentId }, select: { id: true, code: true, name: true } })
      : null;
    const presented = this.presentBusiness({ ...business, accountAgentSummary: accountAgent });
    return actor ? businessForViewer(presented, await this.agentViewer(actor.id, actor.role)) : presented;
  }

  async recordVisit(businessId: string, dto: RecordVisitDto, actorId: string) {
    if (typeof dto.latitude !== 'number' || typeof dto.longitude !== 'number') {
      throw new BadRequestException('latitude and longitude are required for visit record');
    }

    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
    });
    if (!business) {
      throw new NotFoundException(`Business '${businessId}' not found`);
    }

    const staff = await this.prisma.staff.findUnique({
      where: { id: actorId },
    });
    if (!staff) {
      throw new NotFoundException(`Staff '${actorId}' not found`);
    }

    const selfieHash = dto.selfieHash?.trim() || null;
    const selfieUrl = dto.selfieUrl?.trim() || null;
    const assignment = dto.assignmentId
      ? await this.prisma.visitAssignment.findUnique({ where: { id: dto.assignmentId } })
      : null;
    if (dto.assignmentId && !assignment) throw new NotFoundException('Visit assignment not found');
    if (assignment) {
      if (
        assignment.businessId !== business.id ||
        assignment.assignedStaffId !== staff.id ||
        assignment.status !== 'assigned'
      ) {
        throw new ForbiddenException('Only the assigned field agent can complete an open visit assignment');
      }
    }
    if (staff.role === 'field_agent') {
      const accountAgent = business.accountAgentId === staff.id;
      const leadCreatedByAgent =
        business.leadCreatedByStaffId === staff.id &&
        ['lead', 'pending_visit'].includes(business.verificationStatus ?? '');
      const assignedOpenVisit =
        assignment?.assignedStaffId === staff.id && assignment.status === 'assigned';
      if (!accountAgent && !leadCreatedByAgent && !assignedOpenVisit) {
        throw new ForbiddenException('Field agents may only write their account businesses, own open visits, or own active leads');
      }
    }
    const purpose = assignment?.purpose ?? dto.purpose ?? 'follow_up';
    // An app sign-up's visit request (business_signup) is its verification visit.
    const isVerification = isVerificationVisitPurpose(purpose);
    if (isVerification) {
      if (!assignment) throw new BadRequestException('A verification visit requires its assigned visit assignment');
      if (!selfieUrl || !selfieHash) {
        throw new BadRequestException('A verification visit requires the visit photo and its hash');
      }
      if (!dto.ownerOtpRequestId || !dto.ownerOtpCode) {
        throw new BadRequestException('Owner presence OTP is required for a verification visit');
      }
      const otpValid = await this.otpService.verifyOtp(dto.ownerOtpRequestId, dto.ownerOtpCode);
      const otpBelongsToOwner = otpValid
        ? await this.otpService.isVerified(dto.ownerOtpRequestId, business.phone, ownerVisitOtpPurpose(assignment.id))
        : false;
      if (!otpBelongsToOwner) {
        throw new BadRequestException('Valid owner presence OTP is required for a verification visit');
      }
    }

    if (selfieHash) {
      const duplicateInVisit = await this.prisma.businessVisit.findFirst({
        where: {
          selfieHash,
          businessId: { not: business.id },
        },
      });
      if (duplicateInVisit) {
        throw new BadRequestException(
          'Duplicate selfie detected: image hash already used for another business record',
        );
      }
    }

    let geofenceFlag = false;
    const radiusMeters =
      Number(process.env.GEOFENCE_RADIUS_METERS) || DEFAULT_GEOFENCE_RADIUS_METERS;

    if (
      typeof business.latitude === 'number' &&
      typeof business.longitude === 'number'
    ) {
      const distance = calculateHaversineDistanceMeters(
        business.latitude,
        business.longitude,
        dto.latitude,
        dto.longitude,
      );
      if (distance > radiusMeters) {
        geofenceFlag = true;
      }
    }

    const visitedAt = dto.visitedAt ? new Date(dto.visitedAt) : this.clock.now();
    const visit = await this.prisma.$transaction(async (tx) => {
      const created = await tx.businessVisit.create({
        data: {
          businessId: business.id,
          staffId: staff.id,
          latitude: dto.latitude,
          longitude: dto.longitude,
          selfieUrl,
          selfieHash,
          geofenceFlag,
          purpose,
          ownerOtpRequestId: isVerification ? dto.ownerOtpRequestId : null,
          photoLive: false,
          assignmentId: assignment?.id ?? null,
          visitedAt,
        },
      });
      if (assignment) {
        const completed = await tx.visitAssignment.updateMany({
          where: {
            id: assignment.id,
            assignedStaffId: staff.id,
            status: 'assigned',
          },
          data: { status: 'done', visitId: created.id },
        });
        if (completed.count !== 1) {
          throw new ForbiddenException('Only the assigned field agent can complete an open visit assignment');
        }
        if (assignment.purpose === 'interview_attendance' && assignment.relatedType === 'interview' && assignment.relatedId) {
          await tx.interview.update({
            where: { id: assignment.relatedId },
            data: { attendanceVisitId: created.id },
          });
        }
      }
      if (geofenceFlag && !business.geofenceFlag) {
        await tx.business.update({
          where: { id: business.id },
          data: { geofenceFlag: true },
        });
      }
      return created;
    });

    await this.auditService.log({
      actorId: staff.id,
      action: 'business.visit_recorded',
      entityType: 'business_visit',
      entityCode: visit.id,
      after: {
        businessId: business.id,
        purpose,
        assignmentId: assignment?.id ?? null,
        ownerOtpRequestId: isVerification ? dto.ownerOtpRequestId : null,
        geofenceFlag,
        photoLive: false,
        assignmentStatus: assignment ? 'done' : null,
      },
      changedFields: ['latitude', 'longitude', 'selfieUrl', 'selfieHash', 'purpose', 'assignmentId', 'assignmentStatus'],
      reason: geofenceFlag ? 'Visit recorded with a geofence mismatch for review' : 'Business visit recorded',
      city: business.city,
    });

    if (isVerification) {
      await this.verificationService.advanceToPendingTlCheckIfReady(business.id, staff.id);
    }

    return visit;
  }

  async erase(id: string, actorId: string) {
    const actor = await this.prisma.staff.findUnique({
      where: { id: actorId },
    });
    if (!actor) {
      throw new NotFoundException(`Staff '${actorId}' not found`);
    }
    // A Manager erases only a business in his own reporting tree or one with no owner yet (AGENTS.md §7); another tree's is 404.
    if (actor.role === 'manager') {
      const wheres = await managerRecordWheres(this.prisma, actor.id);
      if (!(await managerSeesRecord(this.prisma, wheres, 'business', id))) {
        throw new NotFoundException('Business not found');
      }
    }

    // One check for every way of deleting a profile (money, refunds, guarantee, placement, interview, vacancy, claim, bypass flag):
    // 409 ERASE_BLOCKED with every reason in plain words.
    await this.anonymisationService.assertCanErase('business', id);

    const res = await this.anonymisationService.anonymise(
      'business',
      id,
      'DPDP erasure request',
      actorId,
    );
    if (res.message.includes('already')) {
      return {
        message: 'Business already erased',
        id: res.id,
        code: res.code,
        anonymisedAt: res.anonymisedAt,
      };
    }

    return this.presentBusiness(await this.prisma.business.findUniqueOrThrow({
      where: { id: res.id },
      include: { branches: true },
    }));
  }

  private presentBusiness<T extends {
    ownerName: string | null;
    phone: string;
    additionalContactName: string | null;
    additionalContactPhone: string | null;
    contactRole: string | null;
  }>(business: T) {
    const contactPersonName = business.additionalContactName ?? business.ownerName;
    const contactPersonPhone = business.additionalContactPhone ?? business.phone;
    const contactPersonRole = business.contactRole ?? 'owner';
    return {
      ...business,
      additionalContactName: contactPersonName,
      additionalContactPhone: contactPersonPhone,
      contactRole: contactPersonRole,
      contactPersonName,
      contactPersonRole,
      contactPersonPhone,
    };
  }

  /** The types typed under "Other" on saved businesses, one per name (case and spaces ignored). */
  async addedBusinessTypes(): Promise<string[]> {
    const rows = await this.prisma.business.findMany({
      where: { businessType: OTHER_BUSINESS_TYPE, businessTypeOther: { not: null } },
      select: { businessTypeOther: true },
      orderBy: { createdAt: 'asc' },
    });
    const byKey = new Map<string, string>();
    for (const row of rows) {
      const name = row.businessTypeOther?.replace(/\s+/g, ' ').trim();
      if (name && !byKey.has(name.toLowerCase())) byKey.set(name.toLowerCase(), name);
    }
    return [...byKey.values()].sort((a, b) => a.localeCompare(b));
  }

  private assertOptionalValue(value: string | undefined, allowed: readonly string[], field: string) {
    if (value === undefined || value === null || value.trim() === '') return;
    if (!allowed.includes(value.trim())) throw new BadRequestException(`${field} is invalid`);
  }

  private assertOptionalTime(value: string | undefined, field: string) {
    if (!value?.trim()) return;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim())) {
      throw new BadRequestException(`${field} must be a time of day, like 9:00 AM`);
    }
  }

  private assertOptionalPincode(value: string | undefined) {
    if (value === undefined || value === null || value.trim() === '') return;
    if (!/^\d{6}$/.test(value.trim())) throw new BadRequestException('pincode must be 6 digits');
  }

  private assertOptionalEmail(value: string | undefined) {
    if (!value?.trim()) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
      throw new BadRequestException('billingEmail is invalid');
    }
  }

  private assertWorkingDays(value: string[] | undefined) {
    if (value === undefined) return;
    if (!Array.isArray(value) || value.length > 7 || value.some((day) => typeof day !== 'string' || !day.trim())) {
      throw new BadRequestException('workingDays is invalid');
    }
  }
}

/** Matches on a registration number refuse the new business; other matches only raise a flag. */
const REGISTRATION_NUMBER_MATCHES = new Set([
  'gst_number', 'licence_number', 'shop_establishment_number', 'udyam_number', 'fssai_number',
]);

/** A business edit saves its numbers as +91 and 10 digits, like every other write. */
function normaliseBusinessPhoneFields(dto: Record<string, unknown>) {
  if (dto.phone !== undefined) dto.phone = requireIndianMobile(dto.phone, 'phone');
  for (const field of ['additionalContactPhone', 'contactWhatsAppPhone'] as const) {
    if (field in dto) dto[field] = optionalIndianMobile(dto[field], field);
  }
}


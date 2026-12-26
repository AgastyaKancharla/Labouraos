import { noCodeGateOn, numberCheckOff } from '../../common/number-proof/no-code-proof';
import { cityOfPincode } from '../../common/geo/pincode-place';
import { NumberProofService } from '../../common/number-proof/number-proof.service';
import { attachFormProof, formProofAnswer, phoneFromPrefill, resolveFormProof } from '../../common/number-proof/form-proof';
import type { FormProof } from '../../common/number-proof/form-proof';
import { PRODUCT_LANGUAGE } from '../../common/language/english-only';
import { OwnTeam, peopleOwnedBy } from '../../common/rbac/own-team';
import { managerRecordWheres } from '../../common/rbac/manager-scope';
import { assertNotBanned } from '../conduct/permanent-ban.check';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';
import { AuditService } from '../../common/audit/audit.service';
import { OtpService } from '../../common/otp/otp.service';
import { clearDraftAfterSubmit, consumeDraftPhoneCheck, draftPhoneCheckHolds } from '../registration-draft/registration-draft.service';
import { CreateReferralDto } from './dto/create-referral.dto';
import { assertNoRawAadhaar, HEARD_FROM_VALUES } from '../job-seeker/job-seeker.validator';
import { EditPolicyService, EditActor, pickEditableFields } from '../../common/edit-policy/edit-policy.service';
import { mobileLookupValues, requireIndianMobile } from '../../common/phone/indian-mobile';
import { sendPhoneChangedNotice } from '../../common/phone/phone-change-notice';
import { moveCustomerAccountWithRecord } from '../../common/customer-auth/customer-phone-follow';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { MessagingService } from '../message/messaging.service';
import { recordFullNumberSearch } from '../../common/phone/full-number-search';

/**
 * The only columns PATCH /referrals/:id writes (security AC-1). Not here, on
 * purpose: phoneVerified, type, businessId, city, photo, pause fields,
 * registeredByStaffId, anonymisedAt and every relation (payments, job seekers,
 * ID checks, customer profiles). A phone change needs an OTP on the new number.
 */
export const ALLOWED_REFERRAL_UPDATE_FIELDS: ReadonlySet<string> = new Set([
  'name',
  'phone',
  'whatsappPhone',
  'individualRole',
  'partnerBusinessType',
  'partnerBusinessName',
  'locality',
  'pincode',
  'latitude',
  'longitude',
  'heardFrom',
]);

export const INDIVIDUAL_ROLES = ['auto_driver', 'shop_staff', 'shop_owner', 'security_guard', 'existing_worker', 'other'];

function validateReferralValues(updates: Record<string, unknown>) {
  if ('name' in updates && (typeof updates.name !== 'string' || !updates.name.trim())) {
    throw new BadRequestException('Name is required');
  }
  if ('pincode' in updates && !/^\d{6}$/.test(String(updates.pincode ?? ''))) {
    throw new BadRequestException('A valid 6-digit pincode is required');
  }
  if ('heardFrom' in updates && !(HEARD_FROM_VALUES as readonly string[]).includes(updates.heardFrom as string)) {
    throw new BadRequestException('heardFrom must be a supported value');
  }
  if ('individualRole' in updates && updates.individualRole !== null && !INDIVIDUAL_ROLES.includes(updates.individualRole as string)) {
    throw new BadRequestException('A valid individualRole is required for individual partners');
  }
}

@Injectable()
export class ReferralService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idService: IdService,
    private readonly auditService: AuditService,
    private readonly otpService: OtpService,
    private readonly editPolicyService: EditPolicyService,
    @Optional() private readonly messaging?: MessagingService,
    @Optional() private readonly customerClock?: CustomerAuthClock,
    // Number proof instead of a code (NO_CODE_PROOF); when absent (hand-built specs) it is made from the database service.
    @Optional() private readonly numberProof?: NumberProofService,
  ) {}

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
    // Security (AC-1): only the partner's own details; status, pause, payouts,
    // who registered him and every linked record have their own routes.
    const updates = pickEditableFields(dto, ALLOWED_REFERRAL_UPDATE_FIELDS, 'referral partner');
    // Saved and compared as +91 and 10 digits, like every other write.
    if (updates.phone !== undefined) updates.phone = requireIndianMobile(updates.phone, 'phone');
    if (updates.whatsappPhone !== undefined) updates.whatsappPhone = requireIndianMobile(updates.whatsappPhone, 'whatsappPhone');
    validateReferralValues(updates);

    const { record, diff } = await this.editPolicyService.assertCanEdit({
      actor: editActor,
      entityType: 'referral',
      entityId: id,
      updates,
      reason,
    });

    if (!diff || !diff.hasChange) {
      return record;
    }

    // Like a job seeker: a new mobile number is checked by OTP on that number.
    let phoneChange: { otpRequestId: string; phone: string } | null = null;
    if (diff.changedFields.includes('phone')) {
      const newPhone = updates.phone as string;
      const otpRequestId = typeof dto.phoneOtpRequestId === 'string' ? dto.phoneOtpRequestId
        : typeof dto.otpRequestId === 'string' ? dto.otpRequestId : null;
      if (!otpRequestId) {
        throw new BadRequestException('Changing the mobile number needs an OTP check on the new number: send an OTP to it and pass phoneOtpRequestId');
      }
      if (!(await this.otpService.isVerified(otpRequestId, newPhone, 'referral'))) {
        throw new BadRequestException('The new mobile number must pass OTP verification before it is saved');
      }
      const taken = await this.prisma.referral.findFirst({
        where: { phone: { in: mobileLookupValues(newPhone) }, id: { not: record.id as string } },
        select: { id: true, code: true },
      });
      if (taken) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          message: 'Already registered — open it. A referral partner with this mobile number already exists',
          existingReferralCode: taken.code,
        });
      }
      // D11: a permanently banned phone never comes back through an edit either.
      await assertNotBanned(this.prisma, { phone: newPhone });
      phoneChange = { otpRequestId, phone: newPhone };
    }
    if (phoneChange && !(await this.otpService.consumeVerified(phoneChange.otpRequestId, phoneChange.phone, 'referral'))) {
      throw new BadRequestException('This verified OTP request has already been used or expired');
    }

    const data: Record<string, unknown> = {};
    for (const key of diff.changedFields) {
      data[key] = updates[key];
    }

    const updated = await this.prisma.referral.update({
      where: { id: record.id as string },
      data: phoneChange ? { ...data, phoneVerified: true } : data,
    });
    if (phoneChange) {
      await this.auditService.log({
        actorId: editActor.id,
        action: 'referral.phone_changed',
        entityType: 'referral',
        entityCode: updated.code,
        after: { phoneVerifiedByOtp: true },
        changedFields: ['phoneVerified'],
        reason: reason ?? 'Mobile number changed after OTP on the new number',
        city: updated.city,
      });
      // M3: the old number is told.
      await sendPhoneChangedNotice(this.messaging, { subjectType: 'referral', subjectId: updated.id, code: updated.code, oldPhone: record.phone as string, newPhone: phoneChange.phone });
      // 6 Dec 2026: the partner's Laboura app account on the old number moves with the record (lost old SIM).
      await moveCustomerAccountWithRecord(this.prisma, this.auditService, { subjectType: 'referral', subjectId: updated.id, subjectCode: updated.code, oldPhone: record.phone as string, newPhone: phoneChange.phone, actorId: editActor.id, now: this.customerClock?.now() ?? new Date(), messaging: this.messaging });
    }

    await this.editPolicyService.logEdit({
      actorId: editActor.id,
      entityType: 'referral',
      entityCode: record.code as string,
      diff,
      reason,
      city: record.city as string | undefined,
    });

    return updated;
  }

  async create(dtoIn: CreateReferralDto, actorId: string, options: { selfRegisteredByAccountId?: string; phoneCheck?: 'otp' | 'pin'; phoneProven?: boolean; registeredForStaffId?: string | null } = {}) {
    // A form opened from a call carries the server's 30-minute reference instead of the number (NO_CODE_PROOF, agent forms only);
    // "This is their WhatsApp number" then fills the WhatsApp number with the same one, on the server.
    let dto: CreateReferralDto = dtoIn;
    if (noCodeGateOn('agent_form') && !options.selfRegisteredByAccountId && !(dtoIn.phone ?? dtoIn.mobileNumber) && dtoIn.phonePrefillRef) {
      const fromCall = phoneFromPrefill(dtoIn.phonePrefillRef, actorId);
      dto = { ...dtoIn, phone: fromCall, whatsappPhone: dtoIn.whatsappPhone?.trim() ? dtoIn.whatsappPhone : (dtoIn.whatsappSameAsPhone === true ? fromCall : dtoIn.whatsappPhone) };
    }
    // PIN sign-in (owner, 10 Dec 2026): only the customer app's own sign-up, number not checked by a code.
    const byPin = options.phoneCheck === 'pin' && Boolean(options.selfRegisteredByAccountId);
    assertNoRawAadhaar(dto);
    // Customer app self-registration: same checks and OTP, no registering agent.
    const auditActorId = options.selfRegisteredByAccountId ? `customer:${options.selfRegisteredByAccountId}` : actorId;

    const submitted = dto as unknown as Record<string, unknown>;
    if (['upiId', 'accountNumber', 'ifsc', 'bankAccount'].some((field) => field in submitted)) {
      throw new BadRequestException('Payout details must be entered by the referral partner through their own link');
    }

    if (!dto.name || typeof dto.name !== 'string' || !dto.name.trim()) {
      throw new BadRequestException('Name is required');
    }

    const typedPhone = (dto.phone ?? dto.mobileNumber)?.trim();
    if (!typedPhone) {
      throw new BadRequestException('Mobile number is required');
    }
    const phone = requireIndianMobile(typedPhone, 'phone');

    const type = dto.type;
    if (!type) throw new BadRequestException("type is required and must be either 'individual' or 'business'");
    if (type !== 'individual' && type !== 'business') {
      throw new BadRequestException("type must be either 'individual' or 'business'");
    }

    if (!dto.whatsappPhone?.trim()) throw new BadRequestException('WhatsApp number is required');
    const whatsappPhone = requireIndianMobile(dto.whatsappPhone, 'whatsappPhone');
    // 22 Nov (owner testing): a partner who is a registered business takes the area, pincode and pin
    // of that business (CA15 no longer asks for them); typed values count only where the business has none.
    let fromBusiness: { locality: string | null; pincode: string | null; latitude: number | null; longitude: number | null } | null = null;
    if (type === 'business' && dto.businessId) {
      fromBusiness = await this.prisma.business.findUnique({ where: { id: dto.businessId }, select: { locality: true, pincode: true, latitude: true, longitude: true } });
      if (!fromBusiness) throw new BadRequestException('businessId must reference a registered business');
    }
    const businessPin = fromBusiness && fromBusiness.latitude !== null && fromBusiness.longitude !== null ? { latitude: fromBusiness.latitude, longitude: fromBusiness.longitude } : null;
    const locality = fromBusiness?.locality?.trim() || dto.locality?.trim() || '';
    const pincode = fromBusiness?.pincode && /^\d{6}$/.test(fromBusiness.pincode) ? fromBusiness.pincode : dto.pincode;
    if (!locality) throw new BadRequestException('Locality is required');
    if (!/^\d{6}$/.test(pincode ?? '')) throw new BadRequestException('A valid 6-digit pincode is required');
    if (!(HEARD_FROM_VALUES as readonly string[]).includes(dto.heardFrom)) {
      throw new BadRequestException('heardFrom is required and must be a supported value');
    }
    if (!businessPin && (dto.latitude === undefined) !== (dto.longitude === undefined)) {
      throw new BadRequestException('latitude and longitude must be provided together');
    }
    if (type === 'individual' && !INDIVIDUAL_ROLES.includes(dto.individualRole ?? '')) {
      throw new BadRequestException('A valid individualRole is required for individual partners');
    }
    if (type === 'business') {
      // A registered business (dto.businessId) was checked above (fromBusiness).
      if (!dto.businessId && (!dto.partnerBusinessType?.trim() || !dto.partnerBusinessName?.trim())) {
        throw new BadRequestException('partnerBusinessType and partnerBusinessName are required for a business partner');
      }
    }

    // NO_CODE_PROOF, gate agent_form (owner, 13 Dec 2026): an agent's form carries the number proof, not a code.
    const byProof = !byPin && !options.selfRegisteredByAccountId && noCodeGateOn('agent_form');
    if (!dto.otpRequestId && !byPin && !byProof) {
      throw new BadRequestException('otpRequestId is required: mobile number must pass OTP verification');
    }

    // 21 Nov (rev 204): a resumed call-agent draft whose mobile was checked by OTP keeps that check.
    const viaDraft = !byPin && !byProof && !options.selfRegisteredByAccountId && await draftPhoneCheckHolds(this.prisma, actorId, dto.otpRequestId ?? '', 'referral', phone);
    // With number proof the server finds the proof again here (their Hi, or the agent's own answered call).
    const proofFound: FormProof | null = byProof
      ? await resolveFormProof(this.proofService(), { staffId: actorId, phone, whatsappPhone, proofMethod: dto.proofMethod })
      : null;
    const isVerified = byPin || viaDraft || proofFound !== null || (byProof && numberCheckOff()) || (await this.otpService.isVerified(dto.otpRequestId ?? '', phone));
    if (!isVerified) {
      throw new BadRequestException('Mobile number must pass OTP verification before registration');
    }

    const existing = await this.prisma.referral.findFirst({
      where: { phone: { in: mobileLookupValues(phone) } },
    });
    if (existing) {
      // Security L1: the 409 tells a staff member the number is ours: a full-number search (audited, 30 an hour).
      if (!options.selfRegisteredByAccountId) {
        await recordFullNumberSearch(this.prisma, this.auditService, { id: actorId }, 'referral_create', phone);
      }
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: 'Already registered — open it. A referral partner with this mobile number already exists',
        existingReferralCode: existing.code,
      });
    }

    // D11 (rev 176): a permanently banned phone cannot register again.
    await assertNotBanned(this.prisma, { phone });
    const otpConsumed = byPin || proofFound !== null || (byProof && numberCheckOff())
      ? true
      : viaDraft
      ? await consumeDraftPhoneCheck(this.prisma, actorId, 'referral', phone)
      : await this.otpService.consumeVerified(dto.otpRequestId ?? '', phone);
    if (!otpConsumed) {
      throw new BadRequestException('This verified OTP request has already been used or expired');
    }

    const code = await this.idService.generateCode('referral');

    const referral = await this.prisma.referral.create({
      data: {
        code,
        name: dto.name.trim(),
        phone,
        // NUMBER_CHECK=off: the number was typed, never checked, so it is not marked verified (review, 17 Dec 2026).
          phoneVerified: (!byPin || options.phoneProven === true) && !(byProof && numberCheckOff()),
        type,
        city: dto.city ?? cityOfPincode(dto.pincode) ?? 'Bengaluru',
        whatsappPhone,
        // English only (rev 193): the partner's messages are in English.
        language: PRODUCT_LANGUAGE,
        individualRole: type === 'individual' ? dto.individualRole : null,
        businessId: type === 'business' ? dto.businessId ?? null : null,
        partnerBusinessType: type === 'business' ? dto.partnerBusinessType?.trim() ?? null : null,
        partnerBusinessName: type === 'business' ? dto.partnerBusinessName?.trim() ?? null : null,
        locality,
        pincode,
        latitude: businessPin ? businessPin.latitude : dto.latitude ?? null,
        longitude: businessPin ? businessPin.longitude : dto.longitude ?? null,
        heardFrom: dto.heardFrom,
        // Who registered the partner: a Team Lead reads only their team's partners.
        registeredByStaffId: options.selfRegisteredByAccountId ? null : (options.registeredForStaffId ?? this.registeringStaffId(actorId)),
      },
    });

    // The proof is linked to the new partner; their Hi chat follows the partner and the saving agent.
    if (proofFound) await attachFormProof(this.proofService(), proofFound, { subjectType: 'referral', subjectId: referral.id }, actorId);

    await this.auditService.log({
      actorId: auditActorId,
      action: 'referral.create',
      entityType: 'referral',
      entityCode: code,
      after: proofFound ? { code, type, // NUMBER_CHECK=off: the number was typed, never checked, so it is not marked verified (review, 17 Dec 2026).
          phoneVerified: (!byPin || options.phoneProven === true) && !(byProof && numberCheckOff()), numberProofMethod: proofFound.proof.method } : { code, type, phoneVerified: (!byPin || options.phoneProven === true) && !(byProof && numberCheckOff()) },
      changedFields: [
        'name', 'phone', 'phoneVerified', 'type', 'whatsappPhone', 'language',
        'individualRole', 'businessId', 'partnerBusinessType', 'partnerBusinessName',
        'locality', 'pincode', 'latitude', 'longitude', 'heardFrom',
      ],
      city: referral.city,
    });
    // 21 Nov (rev 204): the agent's unfinished partner form is done.
    if (!options.selfRegisteredByAccountId) await clearDraftAfterSubmit(this.prisma, actorId, 'referral');

    return proofFound ? { ...referral, numberProof: formProofAnswer(proofFound) } : referral;
  }

  /** The number-proof service (injected; a hand-built spec gets one made from the database service). */
  private proofService(): NumberProofService {
    return this.numberProof ?? new NumberProofService(this.prisma, this.auditService);
  }

  async findAll(viewer?: { id: string; role: string }) {
    return this.prisma.referral.findMany({
      where: await this.readScope(viewer),
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(id: string, viewer?: { id: string; role: string }) {
    const referral = await this.prisma.referral.findFirst({
      where: { AND: [{ OR: [{ id }, { code: id }] }, await this.readScope(viewer)] },
      include: {
        jobSeekers: true,
        payments: true,
      },
    });
    if (!referral) {
      throw new NotFoundException(`Referral partner '${id}' not found`);
    }
    return referral;
  }

  /**
   * A Team Lead reads only partners registered by their team (themselves and the
   * people who report to them). Partners registered before this was kept have no
   * registering agent and are left to the CEO and Managers. Others as before.
   */
  private async readScope(viewer?: { id: string; role: string }): Promise<Prisma.ReferralWhereInput> {
    // A Manager: his reporting tree's partners and those with no owner yet (AGENTS.md §7, rev 182).
    if (viewer?.role === 'manager') return (await managerRecordWheres(this.prisma, viewer.id)).referral;
    if (viewer?.role !== 'team_lead') return {};
    // The same team every Team Lead check uses (OwnTeam).
    // Registered by the team or assigned to it by the Team Lead (peopleOwnedBy, rev 194).
    return peopleOwnedBy(await new OwnTeam(this.prisma).memberIds(viewer.id));
  }

  /** The registering agent: the signed-in staff member (the only caller), never 'system'. */
  private registeringStaffId(actorId: string): string | null {
    return actorId && actorId !== 'system' ? actorId : null;
  }

  /**
   * Pause a partner (CEO only — enforced on the route; guide, Referral
   * partners). A reason is required and the change is audited. While paused,
   * new referrals naming this partner are refused (JobSeekerService.create);
   * payouts already earned are still paid.
   */
  async pause(id: string, actorId: string, reason: unknown) {
    const text = typeof reason === 'string' ? reason.trim() : '';
    if (!text) throw new BadRequestException('A reason is required to pause a partner');
    const partner = await this.prisma.referral.findUnique({ where: { id } });
    if (!partner) throw new NotFoundException(`Referral partner '${id}' not found`);
    if (partner.pausedAt) throw new BadRequestException(`${partner.code} is already paused`);
    const updated = await this.prisma.referral.update({
      where: { id },
      data: { pausedAt: new Date(), pausedByStaffId: actorId, pauseReason: text },
    });
    await this.auditService.log({
      actorId,
      action: 'referral.paused',
      entityType: 'referral',
      entityCode: partner.code,
      before: { pausedAt: null },
      after: { pausedAt: updated.pausedAt?.toISOString(), pauseReason: text },
      reason: text,
    });
    return updated;
  }

  /** Unpause: the partner takes new referrals again. Audited. */
  async unpause(id: string, actorId: string, reason?: unknown) {
    const partner = await this.prisma.referral.findUnique({ where: { id } });
    if (!partner) throw new NotFoundException(`Referral partner '${id}' not found`);
    if (!partner.pausedAt) throw new BadRequestException(`${partner.code} is not paused`);
    const updated = await this.prisma.referral.update({
      where: { id },
      data: { pausedAt: null, pausedByStaffId: null, pauseReason: null },
    });
    const text = typeof reason === 'string' && reason.trim() ? reason.trim() : undefined;
    await this.auditService.log({
      actorId,
      action: 'referral.unpaused',
      entityType: 'referral',
      entityCode: partner.code,
      before: { pausedAt: partner.pausedAt.toISOString(), pauseReason: partner.pauseReason },
      after: { pausedAt: null },
      ...(text ? { reason: text } : {}),
    });
    return updated;
  }
}

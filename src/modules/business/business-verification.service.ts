import { OwnTeam, businessOwners, businessesOwnedBy } from '../../common/rbac/own-team';
import {
  BadRequestException,
  ForbiddenException,
  HttpStatus,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma, Staff } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { OtpService } from '../../common/otp/otp.service';
import { calculateHaversineDistanceMeters } from '../../common/geo/geo.util';
import {
  getCalendarPartsInTimezone,
  localCalendarToUtc,
} from '../../common/time/period-boundary';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { BusinessClock } from './business-clock';
import { testModeFields } from '../../common/otp/otp-test-mode';
import { CustomerNotificationHooks } from '../customer-notification/customer-notification-hooks.service';
import { VERIFICATION_VISIT_PURPOSES } from './business.constants';
import { PricingService } from '../pricing/pricing.service';
import { isMinimumWageZone } from '../trade/minimum-wage';
import { recheckVacancyWageFlags } from '../vacancy/wage-recheck';
import { ownerVisitOtpPurpose } from '../../common/otp/bound-otp-purposes';
import { onApprovedLeave } from '../field-visit/field-handover.service';
import { businessCheckRequired } from './business-check-switch';
import { AUTO_CHECK_FLAG, BusinessAutoCheckService, isHouseholdBusiness } from './business-auto-check.service';
import { findFieldAgentShopProof } from './business-field-proof';
import { codedError } from '../../common/http/coded-error';
import { CEO_OVERRIDE_CHECKS, CeoOverride, TL_OWN_BUSINESS_MESSAGE, businessCheckRoutes, parseCeoOverride, teamLeadOnboardedHimself } from './business-check-route';

/**
 * 21 Nov: a verification visit proven to be at the shop: GPS inside the geofence (geofenceFlag
 * false), photos from the live camera (photoLive true), a stored selfie (hash, not just a URL)
 * and no faked-GPS sign. Only then does it unlock candidates before the Team Lead's check.
 */
export function isAtShopVerification(visit: { geofenceFlag: boolean; photoLive: boolean | null; selfieHash: string | null; gpsSuspect: boolean }): boolean {
  return visit.geofenceFlag === false && visit.photoLive === true && Boolean(visit.selfieHash) && !visit.gpsSuspect;
}

/** Owner decision 18 Dec 2026: the reason written when a field agent's visit verifies a business. */
export const FIELD_VISIT_VERIFIED_REASON = "Field agent's visit proof (GPS, live photos) and signed agreement: no Team Lead check (owner, 18 Dec 2026)";
/** Owner decision 18 Dec 2026: a signed business with no field visit proof waits for a visit, not for a Team Lead. */
export const FIELD_VISIT_NEEDED_REASON = "Agreement signed, no field agent's visit proof yet: verification visit requested (no Team Lead check, owner 18 Dec 2026)";
/** The statuses a business can still be verified from. */
const FIELD_VERIFY_STATUSES = ['lead', 'pending_visit', 'pending_tl_check'];
/** Visit requests that verify a business (an app sign-up's request is one). */
const VERIFICATION_REQUEST_PURPOSES = ['verification', 'business_signup'];
/** The Team Lead's open items about a business's check, closed once it is verified or decided. */
export const BUSINESS_CHECK_FLAG_KINDS = [AUTO_CHECK_FLAG, 'in_person_onboarding_review', 'no_documents_check'] as const;

/** The IST calendar day of an instant, "YYYY-MM-DD". */
function getCalendarDateKey(at: Date): string {
  const p = getCalendarPartsInTimezone(at, 'Asia/Kolkata');
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

// business_signup: a business that signed up in the customer app (proposal 4.2).
// candidate_report (25 Nov, B6): a candidate said after the first interview that the shop or job was not real.
const VISIT_PURPOSES = ['verification', 'revisit', 'interview_attendance', 'follow_up', 'business_signup', 'candidate_report'] as const;

export interface CreateVisitAssignmentDto {
  purpose: string;
  relatedType?: string;
  relatedId?: string;
}

export interface CheckInDto {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
}

@Injectable()
export class BusinessVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly otpService: OtpService,
    private readonly reviewFlagService: ReviewFlagService,
    private readonly clock: BusinessClock,
    @Optional() private readonly customerNotifications?: CustomerNotificationHooks,
    @Optional() private readonly pricing?: PricingService,
    @Optional() private readonly autoCheck?: BusinessAutoCheckService,
  ) {}

  /**
   * Office staff set a business's legal minimum wage zone (rev 193): Team
   * Lead of the business's team, Manager or CEO, with a reason. The zone is
   * then kept when the address is edited. Vacancies not yet filled, closed
   * or cancelled are checked again against the new zone (belowLegalMinimum
   * and the figure); an owner-told tick already given stays as it was.
   */
  async setMinimumWageZone(businessId: string, actorId: string, zone: unknown, reason: string) {
    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (!trimmedReason) throw new BadRequestException('A reason is required to change the minimum wage zone');
    const next = typeof zone === 'string' && /^[123]$/.test(zone) ? Number(zone) : zone;
    if (!isMinimumWageZone(next)) throw new BadRequestException('zone must be 1, 2 or 3');
    const actor = await this.requireReviewActor(actorId);
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) throw new NotFoundException(`Business '${businessId}' not found`);
    await this.assertTeamLeadOwnsBusiness(actor, business.leadCreatedByStaffId, business.accountAgentId);
    const policy = this.pricing ? await this.pricing.current() : null;
    const { updated, rechecked } = await this.prisma.$transaction(async (tx) => {
      const row = await tx.business.update({
        where: { id: businessId },
        data: { minimumWageZone: next, minimumWageZoneSource: 'staff' },
      });
      // The one wage check (B7, 5 Dec), with the new zone this transaction just saved.
      const changed = policy ? await recheckVacancyWageFlags(tx, policy, { businessId }) : 0;
      return { updated: row, rechecked: changed };
    });
    await this.auditService.log({
      actorId,
      action: 'business.minimum_wage_zone_set',
      entityType: 'business',
      entityCode: business.code,
      before: { minimumWageZone: business.minimumWageZone, minimumWageZoneSource: business.minimumWageZoneSource },
      after: { minimumWageZone: next, minimumWageZoneSource: 'staff', vacanciesRechecked: rechecked },
      changedFields: ['minimumWageZone', 'minimumWageZoneSource'],
      reason: trimmedReason,
      city: business.city,
    });
    return { ...updated, vacanciesRechecked: rechecked };
  }

  async listAssignments(staffId: string, role: string) {
    const staff = await this.prisma.staff.findUnique({ where: { id: staffId } });
    if (!staff) throw new NotFoundException('Staff not found');
    let where: Prisma.VisitAssignmentWhereInput;
    if (role === 'field_agent') {
      where = { assignedStaffId: staffId, status: 'assigned' };
    } else if (role === 'team_lead') {
      const teamIds = await new OwnTeam(this.prisma).memberIds(staffId);
      // Owner rule: a business is its account agent's team's, else its lead creator's team's.
      // An app sign-up with neither belongs to the Team Lead of the suggested field agent;
      // with no suggestion either it belongs to no team (Managers and the CEO).
      where = { status: 'pending', OR: [
        { business: businessesOwnedBy(teamIds) },
        { purpose: 'business_signup', suggestedStaffId: { in: teamIds }, business: { leadCreatedByStaffId: null, accountAgentId: null } },
      ] };
    } else {
      where = { status: 'pending' };
    }
    const rows = await this.prisma.visitAssignment.findMany({
      where,
      orderBy: { createdAt: 'asc' },
      include: {
        business: { select: { id: true, code: true, name: true, locality: true, documentsStatus: true, verificationStatus: true } },
        suggestedStaff: { select: { id: true, code: true, name: true } },
        assignedStaff: { select: { id: true, code: true, name: true } },
      },
    });
    return rows;
  }

  async checkIn(staffId: string, dto: CheckInDto) {
    const now = this.clock.now();
    const staff = await this.prisma.staff.findUnique({ where: { id: staffId } });
    if (!staff) throw new NotFoundException('Field agent not found');
    this.assertAvailableFieldAgent(staff, now);
    if (
      !Number.isFinite(dto.latitude) ||
      dto.latitude < -90 ||
      dto.latitude > 90 ||
      !Number.isFinite(dto.longitude) ||
      dto.longitude < -180 ||
      dto.longitude > 180 ||
      !Number.isFinite(dto.accuracyMeters) ||
      dto.accuracyMeters < 0
    ) {
      throw new BadRequestException('Valid latitude, longitude and accuracyMeters are required');
    }

    const row = await this.prisma.fieldCheckIn.create({
      data: {
        staffId,
        latitude: dto.latitude,
        longitude: dto.longitude,
        accuracyMeters: dto.accuracyMeters,
        checkedInAt: now,
      },
    });
    await this.auditService.log({
      actorId: staffId,
      action: 'field_agent.checked_in',
      entityType: 'field_check_in',
      entityCode: row.id,
      after: { checkedInAt: now.toISOString() },
      changedFields: ['latitude', 'longitude', 'accuracyMeters', 'checkedInAt'],
      reason: 'Field agent checked in for a visit',
      city: staff.city,
    });
    return { id: row.id, checkedInAt: row.checkedInAt };
  }

  async createAssignment(businessId: string, actorId: string, dto: CreateVisitAssignmentDto) {
    if (!(VISIT_PURPOSES as readonly string[]).includes(dto.purpose)) {
      throw new BadRequestException('purpose must be verification, revisit, interview_attendance, follow_up or candidate_report');
    }
    const actor = await this.requireReviewActor(actorId);
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) throw new NotFoundException(`Business '${businessId}' not found`);
    await this.assertTeamLeadOwnsBusiness(actor, business.leadCreatedByStaffId, business.accountAgentId);
    // 25 Nov (rev 211, B5): a Team Lead may also ask for a visit while he checks a business the
    // automatic check sent him (pending_tl_check); the status then stays as it is.
    const visitWhileChecking = dto.purpose === 'verification' && business.verificationStatus === 'pending_tl_check';
    if (dto.purpose === 'verification' && business.verificationStatus !== 'lead' && !visitWhileChecking) {
      throw new BadRequestException('A verification visit can only be assigned while the business is a lead or waits for the Team Lead check');
    }

    const suggestedStaffId =
      dto.purpose === 'verification' || dto.purpose === 'candidate_report' ? await this.suggestFieldAgent(business) : null;
    const assignment = await this.prisma.$transaction(async (tx) => {
      const created = await tx.visitAssignment.create({
        data: {
          businessId,
          purpose: dto.purpose,
          suggestedStaffId,
          relatedType: dto.relatedType?.trim() || null,
          relatedId: dto.relatedId?.trim() || null,
          status: 'pending',
        },
        include: { suggestedStaff: { select: { id: true, code: true, name: true } } },
      });
      // 27 Dec 2026: with the business check off a visit someone books anyway does not move the business to "visit needed".
      if (dto.purpose === 'verification' && !visitWhileChecking && businessCheckRequired()) {
        await tx.business.update({
          where: { id: businessId },
          data: { verificationStatus: 'pending_visit' },
        });
        await recordStatusChange(tx, {
          subjectType: 'business',
          subjectId: businessId,
          fromStatus: business.verificationStatus,
          toStatus: 'pending_visit',
          changedByStaffId: actorId,
          reason: 'Verification visit assigned',
          changedAt: this.clock.now(),
        });
      }
      return created;
    });
    await this.auditService.log({
      actorId,
      action: 'business.visit_assignment_created',
      entityType: 'visit_assignment',
      entityCode: assignment.id,
      after: {
        businessId,
        purpose: assignment.purpose,
        suggestedStaffId: assignment.suggestedStaffId,
        status: assignment.status,
      },
      changedFields: ['purpose', 'suggestedStaffId', 'status'],
      city: business.city,
    });
    return assignment;
  }

  /**
   * 25 Nov (rev 211, B6): a candidate said after the first interview that the shop or job was not
   * real: a field visit request (purpose candidate_report) with the nearest available field agent
   * suggested; the Team Lead confirms or changes it. One open request per business.
   */
  async requestCandidateReportVisit(businessId: string, interviewId: string) {
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) return null;
    const open = await this.prisma.visitAssignment.findFirst({
      where: { businessId, purpose: 'candidate_report', status: { in: ['pending', 'assigned'] } },
      select: { id: true },
    });
    if (open) return open;
    const suggestedStaffId = await this.suggestFieldAgent(business);
    const assignment = await this.prisma.visitAssignment.create({
      data: { businessId, purpose: 'candidate_report', suggestedStaffId, relatedType: 'interview', relatedId: interviewId, status: 'pending' },
    });
    await this.auditService.log({
      actorId: 'system',
      action: 'business.visit_assignment_created',
      entityType: 'visit_assignment',
      entityCode: assignment.id,
      after: { businessId, purpose: 'candidate_report', suggestedStaffId, relatedType: 'interview', relatedId: interviewId, status: 'pending' },
      changedFields: ['purpose', 'suggestedStaffId', 'relatedType', 'relatedId', 'status'],
      city: business.city,
      reason: 'A candidate said the shop or job was not real: field visit to check it',
    });
    return assignment;
  }

  async createInterviewAttendanceAssignment(businessId: string, interviewId: string, actorId: string) {
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) throw new NotFoundException(`Business '${businessId}' not found`);
    const suggestedStaffId = await this.suggestFieldAgent(business);
    const assignment = await this.prisma.visitAssignment.create({
      data: {
        businessId,
        purpose: 'interview_attendance',
        suggestedStaffId,
        relatedType: 'interview',
        relatedId: interviewId,
        status: 'pending',
      },
    });
    await this.auditService.log({
      actorId,
      action: 'business.visit_assignment_created',
      entityType: 'visit_assignment',
      entityCode: assignment.id,
      after: { businessId, purpose: 'interview_attendance', suggestedStaffId, relatedType: 'interview', relatedId: interviewId, status: 'pending' },
      changedFields: ['purpose', 'suggestedStaffId', 'relatedType', 'relatedId', 'status'],
      city: business.city,
      reason: 'Attendance support assigned for a confirmed interview',
    });
    return assignment;
  }

  async assign(assignmentId: string, actorId: string, assignedStaffId: string) {
    if (!assignedStaffId) throw new BadRequestException('assignedStaffId is required');
    const actor = await this.requireReviewActor(actorId);
    const assignment = await this.prisma.visitAssignment.findUnique({
      where: { id: assignmentId },
      include: { business: true },
    });
    if (!assignment) throw new NotFoundException('Visit assignment not found');
    if (assignment.purpose === 'business_signup' && actor.role === 'team_lead') {
      // App sign-up. The business's team (businessOwners): the account agent's, else the lead
      // creator's; with neither, the suggested field agent's team; with no suggestion either it
      // is no team's (Managers and the CEO). The field agent sent is always the Team Lead's own.
      const team = new OwnTeam(this.prisma);
      const owners = businessOwners(assignment.business);
      const mine = owners.length
        ? await team.includesAny(actor.id, owners)
        : Boolean(assignment.suggestedStaffId) && (await team.includes(actor.id, assignment.suggestedStaffId));
      if (!mine) throw new ForbiddenException('Team Leads may only assign visits for their own team’s businesses');
      if (!(await team.includes(actor.id, assignedStaffId))) throw new ForbiddenException('Team Leads may only send their own field agents');
    } else {
      await this.assertTeamLeadOwnsBusiness(
        actor,
        assignment.business.leadCreatedByStaffId,
        assignment.business.accountAgentId,
      );
    }
    if (assignment.status !== 'pending') {
      throw new BadRequestException('Only pending visit assignments can be assigned');
    }
    const fieldAgent = await this.prisma.staff.findUnique({ where: { id: assignedStaffId } });
    if (!fieldAgent) throw new NotFoundException('Field agent not found');
    await this.assertTeamLeadPicksOwnAgent(actor, fieldAgent.id);
    if (fieldAgent.city !== assignment.business.city) {
      throw new BadRequestException('The assigned field agent must work in the business city');
    }
    this.assertAvailableFieldAgent(fieldAgent, this.clock.now());

    const updated = await this.prisma.visitAssignment.update({
      where: { id: assignmentId },
      data: { assignedStaffId, assignedByStaffId: actorId, status: 'assigned' },
      include: { assignedStaff: { select: { id: true, code: true, name: true } } },
    });
    await this.auditService.log({
      actorId,
      action: 'business.visit_assignment_assigned',
      entityType: 'visit_assignment',
      entityCode: assignment.id,
      before: { assignedStaffId: assignment.assignedStaffId, status: assignment.status },
      after: { assignedStaffId, assignedByStaffId: actorId, status: updated.status },
      changedFields: ['assignedStaffId', 'assignedByStaffId', 'status'],
      city: assignment.business.city,
    });
    // Customer app notification (Agent C): "visit booked" when the owner picked a time in the app.
    await this.customerNotifications?.visitAssigned(updated.id);
    // 21 Nov: assigning to someone on approved leave today goes ahead with a warning on the screen.
    const onLeave = await onApprovedLeave(this.prisma, [assignedStaffId], getCalendarDateKey(this.clock.now()));
    return { ...updated, assignedStaffOnLeave: onLeave.has(assignedStaffId) };
  }

  /**
   * A business that signed up in the customer app: the visit request the
   * customer app made (purpose business_signup, no field agent yet) becomes
   * its verification visit. The business moves to "visit pending" and the
   * nearest available field agent is suggested; the Team Lead confirms or
   * changes it with one tap (guide: verification visits). Never creates a
   * second request. Returns the suggested field agent, if any.
   */
  async prepareSignupVisit(assignmentId: string): Promise<string | null> {
    const assignment = await this.prisma.visitAssignment.findUnique({ where: { id: assignmentId }, include: { business: true } });
    if (!assignment || assignment.purpose !== 'business_signup' || assignment.status !== 'pending') return null;
    const business = assignment.business;
    // 27 Dec 2026: with the business check off nobody is sent to check it, and its status does not move.
    if (!businessCheckRequired()) return null;
    if (business.verificationStatus === 'lead') {
      await this.prisma.$transaction(async (tx) => {
        const moved = await tx.business.updateMany({ where: { id: business.id, verificationStatus: 'lead' }, data: { verificationStatus: 'pending_visit' } });
        if (moved.count === 1) {
          await recordStatusChange(tx, {
            subjectType: 'business',
            subjectId: business.id,
            fromStatus: 'lead',
            toStatus: 'pending_visit',
            changedByStaffId: null,
            reason: 'Signed up in the Laboura app: verification visit requested',
            changedAt: this.clock.now(),
          });
        }
      });
    }
    if (assignment.suggestedStaffId) return assignment.suggestedStaffId;
    const suggestedStaffId = await this.suggestFieldAgent(business);
    if (!suggestedStaffId) return null;
    const updated = await this.prisma.visitAssignment.updateMany({
      where: { id: assignment.id, status: 'pending', suggestedStaffId: null },
      data: { suggestedStaffId },
    });
    return updated.count === 1 ? suggestedStaffId : null;
  }

  async sendOwnerOtp(businessId: string, assignmentId: string, staffId: string, channel?: 'whatsapp' | 'sms') {
    const assignment = await this.prisma.visitAssignment.findFirst({
      where: {
        id: assignmentId,
        businessId,
        purpose: { in: [...VERIFICATION_VISIT_PURPOSES] },
        assignedStaffId: staffId,
        status: 'assigned',
      },
      include: { business: { select: { phone: true } } },
    });
    if (!assignment) throw new ForbiddenException('Only the assigned field agent may request owner presence OTP');
    // Bound to this visit: the check (field visit or visit form) asks for the same purpose.
    const result = await this.otpService.sendBoundOtp(assignment.business.phone, ownerVisitOtpPurpose(assignment.id), staffId, undefined, channel);
    const digits = assignment.business.phone.replace(/\D/g, '');
    return { success: true, requestId: result.requestId, phone: `******${digits.slice(-4)}`, ...testModeFields(result) };
  }

  /**
   * Owner decision 18 Dec 2026: no Team Lead check of a business ("their field agent is doing the
   * visit, taking the pictures; that is enough"). After the agreement is signed, after a field
   * agent's visit, and again whenever a missing proof or photo is added:
   * 1. the automatic check passes → verified automatically, as before (rev 211, B3);
   * 2. a field agent's visit proof at the shop (findFieldAgentShopProof: GPS at the pin, live photo,
   *    selfie) and the signed agreement → verified straight away, whether the automatic check
   *    passed or failed, documents or not, small business, standard or household
   *    ({@link verifyByFieldVisitIfReady});
   * 3. signed but no such visit (an app sign-up or a call-in whose automatic check failed) →
   *    pending_visit with ONE open verification visit request; the field agent's visit then
   *    finishes it by (2) ({@link sendForFieldVisit}).
   * Nothing is sent to pending_tl_check any more, except a business that matches a permanent ban
   * (BusinessAutoCheckService.run: a person decides that). The method name is kept for its callers.
   */
  async advanceToPendingTlCheckIfReady(businessId: string, changedByStaffId?: string | null) {
    const business = await this.prisma.business.findUnique({ where: { id: businessId }, select: { businessType: true, verificationStatus: true } });
    if (!business || !FIELD_VERIFY_STATUSES.includes(business.verificationStatus ?? 'lead')) return null;
    const signed = await this.prisma.businessAgreement.findFirst({ where: { businessId }, select: { id: true } });
    if (!signed) return null;
    if (this.autoCheck && !isHouseholdBusiness(business.businessType)) {
      // Records the check's result and reasons. Passed: verified. Failed: the status is left alone.
      const outcome = await this.autoCheck.run(businessId, changedByStaffId ? 'field or staff step' : 'agreement or owner photo');
      if (outcome.ran && outcome.passed) return { verificationStatus: 'verified' };
      if (outcome.ran && outcome.heldForBan) return { verificationStatus: 'pending_tl_check' };
    }
    const verified = await this.verifyByFieldVisitIfReady(businessId, changedByStaffId);
    if (verified) return verified;
    return this.sendForFieldVisit(businessId, changedByStaffId);
  }

  /**
   * Rule (2) of {@link advanceToPendingTlCheckIfReady} (owner, 18 Dec 2026): the signed agreement and
   * a field agent's visit proof at the shop make the business verified, with no Team Lead. The
   * visiting field agent is who verified it and, when it has none, its account agent. Open visit
   * requests not yet started are cancelled, and the Team Lead's open items about the business
   * (in-person review, no-documents check, failed automatic check) are closed. Returns null, and
   * changes nothing, when either piece is missing. Safe to run many times.
   */
  async verifyByFieldVisitIfReady(businessId: string, changedByStaffId?: string | null) {
    const now = this.clock.now();
    const done = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`business-verification:${businessId}`}))`);
      const business = await tx.business.findUnique({ where: { id: businessId } });
      if (!business || !FIELD_VERIFY_STATUSES.includes(business.verificationStatus ?? 'lead')) return null;
      const agreement = await tx.businessAgreement.findFirst({ where: { businessId }, orderBy: { signedAt: 'desc' }, select: { id: true } });
      if (!agreement) return null;
      const proof = await findFieldAgentShopProof(tx, business);
      if (!proof) return null;
      const accountAgentSet = !business.accountAgentId;
      // Onboarded in person: registered at the shop by the agent whose visit it is (kept for the screens).
      const inPerson = !business.inPersonOnboardedAt && business.leadChannel === 'field_visit' && business.leadCreatedByStaffId === proof.staffId;
      const row = await tx.business.update({
        where: { id: businessId },
        data: {
          verificationStatus: 'verified',
          verifiedAt: now,
          verifiedByStaffId: proof.staffId,
          fieldVerifiedAt: business.fieldVerifiedAt ?? now,
          inPersonOnboardedAt: inPerson ? now : business.inPersonOnboardedAt,
          accountAgentId: accountAgentSet ? proof.staffId : business.accountAgentId,
          accountAgentAssignedAt: accountAgentSet ? now : business.accountAgentAssignedAt,
        },
      });
      await recordStatusChange(tx, {
        subjectType: 'business',
        subjectId: businessId,
        fromStatus: business.verificationStatus,
        toStatus: 'verified',
        changedByStaffId: changedByStaffId ?? null,
        reason: FIELD_VISIT_VERIFIED_REASON,
        changedAt: now,
      });
      // No other visit is needed: a request nobody has started is cancelled (one with a visit under way stays).
      const cancelled = await tx.visitAssignment.updateMany({
        where: {
          businessId,
          purpose: { in: VERIFICATION_REQUEST_PURPOSES },
          OR: [{ status: 'pending' }, { status: 'assigned', businessVisits: { none: {} } }],
        },
        data: { status: 'cancelled' },
      });
      return { business, row, proof, agreementId: agreement.id, accountAgentSet, inPerson, cancelled: cancelled.count };
    });
    if (!done) return null;
    const { business, row, proof } = done;
    await this.auditService.log({
      actorId: changedByStaffId ?? 'system',
      action: 'business.verified_by_field_visit',
      entityType: 'business',
      entityCode: business.code,
      before: { verificationStatus: business.verificationStatus, accountAgentId: business.accountAgentId, fieldVerifiedAt: business.fieldVerifiedAt?.toISOString() ?? null },
      after: {
        verificationStatus: 'verified',
        verifiedAt: now.toISOString(),
        verifiedByStaffId: proof.staffId,
        accountAgentId: row.accountAgentId,
        visitId: proof.visitId,
        agreementId: done.agreementId,
        autoCheckStatus: business.autoCheckStatus,
        documentsStatus: business.documentsStatus,
        visitRequestsCancelled: done.cancelled,
        ...(done.inPerson ? { inPersonOnboardedAt: now.toISOString() } : {}),
      },
      changedFields: ['verificationStatus', 'verifiedAt', 'verifiedByStaffId', 'fieldVerifiedAt', ...(done.inPerson ? ['inPersonOnboardedAt'] : []), ...(done.accountAgentSet ? ['accountAgentId', 'accountAgentAssignedAt'] : [])],
      reason: FIELD_VISIT_VERIFIED_REASON,
      city: business.city,
    });
    if (done.accountAgentSet) {
      await this.logAccountAgentSet(business, {
        actorId: changedByStaffId ?? 'system',
        accountAgentId: proof.staffId,
        assignedAt: now,
        action: 'business.account_agent_assigned',
        reason: "Verified by this field agent's visit; the business had no account agent",
      });
    }
    await this.closeBusinessCheckFlags(businessId, "Verified by the field agent's visit proof and the signed agreement: no Team Lead check (owner, 18 Dec 2026)");
    await this.customerNotifications?.businessApproved(businessId);
    return { verificationStatus: 'verified', verifiedByStaffId: proof.staffId };
  }

  /**
   * Rule (3) of {@link advanceToPendingTlCheckIfReady}: signed, but no field agent has proven the
   * shop yet. The business waits for a visit (pending_visit), never for a Team Lead, and has one
   * open verification visit request (an app sign-up's own request counts; a second is never made).
   */
  private async sendForFieldVisit(businessId: string, changedByStaffId?: string | null) {
    // 27 Dec 2026: with the business check off no visit is asked for and the signed business is usable as it is.
    if (!businessCheckRequired()) return null;
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business || !FIELD_VERIFY_STATUSES.includes(business.verificationStatus ?? 'lead')) return null;
    const suggestedStaffId = await this.suggestFieldAgent(business);
    const now = this.clock.now();
    const done = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`business-verification:${businessId}`}))`);
      const current = await tx.business.findUnique({ where: { id: businessId }, select: { verificationStatus: true, inPersonOnboardedAt: true, fieldVerifiedAt: true } });
      const from = current?.verificationStatus ?? 'lead';
      if (!current || !FIELD_VERIFY_STATUSES.includes(from)) return null;
      // A business that already sees candidates while it waits (onboarded in person, or verified at the
      // shop before 18 Dec) keeps its status: moving it to pending_visit would take its candidates away.
      // It only gets the visit request; that visit then verifies it.
      const keepsCandidates = from === 'pending_tl_check' && Boolean(current.inPersonOnboardedAt || current.fieldVerifiedAt);
      const to = keepsCandidates ? from : 'pending_visit';
      if (from !== to) {
        await tx.business.update({ where: { id: businessId }, data: { verificationStatus: 'pending_visit' } });
        await recordStatusChange(tx, {
          subjectType: 'business',
          subjectId: businessId,
          fromStatus: from,
          toStatus: 'pending_visit',
          changedByStaffId: changedByStaffId ?? null,
          reason: FIELD_VISIT_NEEDED_REASON,
          changedAt: now,
        });
      }
      const open = await tx.visitAssignment.findFirst({
        where: { businessId, purpose: { in: VERIFICATION_REQUEST_PURPOSES }, status: { in: ['pending', 'assigned'] } },
        select: { id: true },
      });
      const created = open
        ? null
        : await tx.visitAssignment.create({ data: { businessId, purpose: 'verification', suggestedStaffId, status: 'pending' }, select: { id: true } });
      return { from, to, assignmentId: (open ?? created)!.id, created: Boolean(created) };
    });
    if (!done) return null;
    // Kept its status and already had its visit request: nothing changed.
    if (done.from === done.to && done.from === 'pending_tl_check' && !done.created) return null;
    if (done.from !== done.to) {
      await this.auditService.log({
        actorId: changedByStaffId ?? 'system',
        action: 'business.sent_for_field_visit',
        entityType: 'business',
        entityCode: business.code,
        before: { verificationStatus: done.from },
        after: { verificationStatus: 'pending_visit', visitAssignmentId: done.assignmentId },
        changedFields: ['verificationStatus'],
        reason: FIELD_VISIT_NEEDED_REASON,
        city: business.city,
      });
    }
    if (done.created) {
      await this.auditService.log({
        actorId: changedByStaffId ?? 'system',
        action: 'business.visit_assignment_created',
        entityType: 'visit_assignment',
        entityCode: done.assignmentId,
        after: { businessId, purpose: 'verification', suggestedStaffId, status: 'pending' },
        changedFields: ['purpose', 'suggestedStaffId', 'status'],
        reason: FIELD_VISIT_NEEDED_REASON,
        city: business.city,
      });
    }
    return { verificationStatus: done.to, visitAssignmentId: done.assignmentId };
  }

  /**
   * Owner decision 18 Dec 2026: every business still waiting in pending_tl_check (from before the
   * decision) goes through the new rules once: the automatic check if it now passes, else the field
   * agent's visit proof, else a verification visit. A business that matches a permanent ban, or has
   * no signed agreement, is left for a person. Writes nothing for a business it cannot move, so it
   * is safe to run many times (at start-up and with the daily first-hire job).
   */
  async sweepTeamLeadChecks(): Promise<{ checked: number; verified: number; sentForVisit: number; left: number }> {
    const rows = await this.prisma.business.findMany({
      where: { verificationStatus: 'pending_tl_check', anonymisedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true, businessType: true, agreements: { take: 1, select: { id: true } } },
    });
    const tally = { checked: rows.length, verified: 0, sentForVisit: 0, left: 0 };
    for (const row of rows) {
      if (!row.agreements.length) {
        tally.left += 1;
        continue;
      }
      if (this.autoCheck && !isHouseholdBusiness(row.businessType)) {
        const evaluated = await this.autoCheck.evaluate(row.id);
        if (evaluated?.facts.banned) {
          tally.left += 1;
          continue;
        }
        if (evaluated?.result.passed) {
          const outcome = await this.autoCheck.run(row.id, 'Team Lead check removed (owner, 18 Dec 2026)');
          if (outcome.ran && outcome.passed) {
            tally.verified += 1;
            continue;
          }
        }
      }
      if (await this.verifyByFieldVisitIfReady(row.id, null)) tally.verified += 1;
      else if (await this.sendForFieldVisit(row.id, null)) tally.sentForVisit += 1;
      else tally.left += 1;
    }
    return tally;
  }

  /** Closes the Team Lead's open items about a business's check (verified by field visit, approved or rejected). */
  private async closeBusinessCheckFlags(businessId: string, resolution: string, actor?: { id: string; role: string }) {
    const open = await this.prisma.reviewFlag.findMany({
      where: { subjectType: 'business', subjectId: businessId, kind: { in: [...BUSINESS_CHECK_FLAG_KINDS] }, status: 'open' },
      select: { id: true },
    });
    for (const flag of open) {
      if (actor) await this.reviewFlagService.resolve(flag.id, actor, { status: 'resolved', resolution }, { closedByOwnWork: true });
      else await this.reviewFlagService.resolveAutomatically(flag.id, resolution);
    }
  }

  /** A Team Lead (own team), Manager or CEO pauses a business: no matching and no new interviews. */
  async pause(businessId: string, actorId: string, reason: string) {
    const trimmedReason = reason?.trim();
    if (!trimmedReason) throw new BadRequestException('A reason is required to pause a business');
    const actor = await this.requireReviewActor(actorId);
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) throw new NotFoundException(`Business '${businessId}' not found`);
    await this.assertTeamLeadOwnsBusiness(actor, business.leadCreatedByStaffId, business.accountAgentId);
    if (business.pausedAt) throw new BadRequestException('This business is already paused');
    const now = this.clock.now();
    const updated = await this.prisma.business.update({
      where: { id: businessId },
      data: { pausedAt: now, pausedByStaffId: actorId, pauseReason: trimmedReason },
    });
    await this.auditService.log({
      actorId,
      action: 'business.paused',
      entityType: 'business',
      entityCode: business.code,
      before: { pausedAt: null, pausedByStaffId: null },
      after: { pausedAt: now.toISOString(), pausedByStaffId: actorId, verificationStatus: business.verificationStatus },
      changedFields: ['pausedAt', 'pausedByStaffId', 'pauseReason'],
      reason: trimmedReason,
      city: business.city,
    });
    return updated;
  }

  async unpause(businessId: string, actorId: string, reason: string) {
    const trimmedReason = reason?.trim();
    if (!trimmedReason) throw new BadRequestException('A reason is required to unpause a business');
    const actor = await this.requireReviewActor(actorId);
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) throw new NotFoundException(`Business '${businessId}' not found`);
    await this.assertTeamLeadOwnsBusiness(actor, business.leadCreatedByStaffId, business.accountAgentId);
    if (!business.pausedAt) throw new BadRequestException('This business is not paused');
    const updated = await this.prisma.business.update({
      where: { id: businessId },
      data: { pausedAt: null, pausedByStaffId: null, pauseReason: null },
    });
    await this.auditService.log({
      actorId,
      action: 'business.unpaused',
      entityType: 'business',
      entityCode: business.code,
      before: { pausedAt: business.pausedAt.toISOString(), pausedByStaffId: business.pausedByStaffId },
      after: { pausedAt: null, pausedByStaffId: null },
      changedFields: ['pausedAt', 'pausedByStaffId', 'pauseReason'],
      reason: trimmedReason,
      city: business.city,
    });
    return updated;
  }

  async approve(businessId: string, actorId: string, accountAgentId?: string, rawOverride?: unknown) {
    const actor = await this.requireReviewActor(actorId);
    let override: CeoOverride | null;
    try {
      override = parseCeoOverride(rawOverride);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) throw new NotFoundException(`Business '${businessId}' not found`);
    await this.assertTeamLeadOwnsBusiness(actor, business.leadCreatedByStaffId, business.accountAgentId);
    // Owner decision 5 Dec 2026 (AGENTS.md §7): a Team Lead never approves a business he onboarded himself.
    if (teamLeadOnboardedHimself(business, actor)) {
      throw codedError(HttpStatus.FORBIDDEN, 'TEAM_LEAD_OWN_BUSINESS', TL_OWN_BUSINESS_MESSAGE);
    }
    if (business.verificationStatus !== 'pending_tl_check') {
      throw new BadRequestException('Business must be pending Team Lead review before approval');
    }
    // Owner decision 5 Dec 2026 (C2-15): only a CEO, and only for a check routed to the CEO queue
    // (no Team Lead), may approve without the Team Lead's own steps — with a written reason.
    if (override) {
      if (actor.role !== 'ceo') {
        throw codedError(HttpStatus.FORBIDDEN, 'CEO_OVERRIDE_ONLY', 'Only the CEO can approve without the checks, for a business whose check waits for the CEO');
      }
      const route = (await businessCheckRoutes(this.prisma, [business])).get(business.id);
      if (route?.to !== 'ceo') {
        throw codedError(HttpStatus.FORBIDDEN, 'CHECK_NOT_ROUTED_TO_CEO', `This business waits for ${route ? route.label.replace(/^Waiting for /, '') : "the Team Lead's check"}: approve it with the usual checks`);
      }
    }

    // Owner decision 18 Dec 2026: the Team Lead check is gone, so Approve (kept for a business still
    // waiting in pending_tl_check) needs only the signed agreement. The no-documents answered call and
    // the small-business steps (ID, address proof, video call) are no longer asked for. The account
    // agent defaults to the agent who visited, as before.
    const agreement = await this.prisma.businessAgreement.findFirst({ where: { businessId } });
    if (!agreement) throw new BadRequestException('A signed business agreement is required before approval');
    let visitStaffId: string | null = business.accountAgentId;
    if (!visitStaffId) {
      const verificationVisit = await this.prisma.businessVisit.findFirst({
        where: {
          businessId,
          purpose: { in: [...VERIFICATION_VISIT_PURPOSES] },
          assignmentId: { not: null },
          ownerOtpRequestId: { not: null },
          selfieUrl: { not: null },
          staff: { role: 'field_agent' },
        },
        orderBy: { visitedAt: 'desc' },
        select: { staffId: true },
      });
      visitStaffId = verificationVisit?.staffId ?? (await findFieldAgentShopProof(this.prisma, business))?.staffId ?? null;
    }
    let finalAccountAgentId = accountAgentId ?? visitStaffId;
    if (accountAgentId) {
      const accountAgent = await this.prisma.staff.findUnique({ where: { id: accountAgentId } });
      if (!accountAgent) throw new NotFoundException('Account agent not found');
      // A Team Lead who names a different account agent picks one from their own team (L1).
      await this.assertTeamLeadPicksOwnAgent(actor, accountAgent.id);
      if (accountAgent.city !== business.city) {
        throw new BadRequestException('The account agent must work in the business city');
      }
      this.assertAvailableFieldAgent(accountAgent, this.clock.now());
    } else if (finalAccountAgentId && finalAccountAgentId !== business.accountAgentId) {
      // 18 Dec 2026: the visiting agent becomes the account agent only when he can take it (active, unlocked,
      // same city); otherwise the business keeps the account agent it has, and Approve still goes through.
      const visitor = await this.prisma.staff.findUnique({ where: { id: finalAccountAgentId } });
      const now = this.clock.now();
      if (!visitor || visitor.city !== business.city || visitor.role !== 'field_agent' || visitor.status !== 'active' || this.isLocked(visitor, now)) {
        finalAccountAgentId = business.accountAgentId;
      }
    }

    const now = this.clock.now();
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.business.update({
        where: { id: businessId },
        data: {
          verificationStatus: 'verified',
          verifiedAt: now,
          verifiedByStaffId: actorId,
          accountAgentId: finalAccountAgentId ?? null,
          accountAgentAssignedAt: finalAccountAgentId ? (finalAccountAgentId === business.accountAgentId ? business.accountAgentAssignedAt ?? now : now) : null,
        },
      });
      await recordStatusChange(tx, {
        subjectType: 'business',
        subjectId: businessId,
        fromStatus: 'pending_tl_check',
        toStatus: 'verified',
        changedByStaffId: actorId,
        reason: override ? 'Business verification approved by the CEO (override)' : 'Business verification approved',
        changedAt: now,
      });
      return row;
    });

    await this.closeBusinessCheckFlags(
      businessId,
      override ? 'The CEO approved the business (override, reason in the audit log)' : 'The business was approved',
      { id: actorId, role: actor.role },
    );
    await this.auditService.log({
      actorId,
      action: 'business.verification_approved',
      entityType: 'business',
      entityCode: business.code,
      before: {
        verificationStatus: business.verificationStatus,
        accountAgentId: business.accountAgentId,
      },
      after: {
        verificationStatus: updated.verificationStatus,
        accountAgentId: updated.accountAgentId,
        verifiedAt: now.toISOString(),
        ...(override
          ? {
              ceoOverride: true,
              verifiedByCeo: override.verified.map((v) => CEO_OVERRIDE_CHECKS[v]),
            }
          : {}),
      },
      changedFields: ['verificationStatus', 'verifiedAt', 'verifiedByStaffId', 'accountAgentId', 'accountAgentAssignedAt'],
      ...(override ? { reason: `CEO override: ${override.reason}` } : {}),
      city: business.city,
    });
    if (override) {
      await this.auditService.log({
        actorId,
        action: 'business.verification_ceo_override',
        entityType: 'business',
        entityCode: business.code,
        after: { verified: override.verified, documentsStatus: business.documentsStatus, verificationPath: business.verificationPath },
        changedFields: [],
        reason: override.reason,
        city: business.city,
      });
    }
    // Customer app notification (Agent C).
    await this.customerNotifications?.businessApproved(businessId);
    return updated;
  }

  async reject(businessId: string, actorId: string, reason: string) {
    const trimmedReason = reason?.trim();
    if (!trimmedReason) throw new BadRequestException('A reason is required to reject business verification');
    const actor = await this.requireReviewActor(actorId);
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) throw new NotFoundException(`Business '${businessId}' not found`);
    await this.assertTeamLeadOwnsBusiness(actor, business.leadCreatedByStaffId, business.accountAgentId);
    if (!['lead', 'pending_visit', 'pending_tl_check'].includes(business.verificationStatus ?? '')) {
      throw new BadRequestException('Business cannot be rejected from its current verification status');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.business.update({
        where: { id: businessId },
        data: { verificationStatus: 'rejected' },
      });
      await recordStatusChange(tx, {
        subjectType: 'business',
        subjectId: businessId,
        fromStatus: business.verificationStatus,
        toStatus: 'rejected',
        changedByStaffId: actorId,
        reason: trimmedReason,
        changedAt: this.clock.now(),
      });
      return row;
    });
    await this.auditService.log({
      actorId,
      action: 'business.verification_rejected',
      entityType: 'business',
      entityCode: business.code,
      before: { verificationStatus: business.verificationStatus },
      after: { verificationStatus: updated.verificationStatus },
      changedFields: ['verificationStatus'],
      reason: trimmedReason,
      city: business.city,
    });
    await this.closeBusinessCheckFlags(businessId, `The business was rejected: ${trimmedReason}`, { id: actorId, role: actor.role });
    return updated;
  }

  async reassignAccountAgent(businessId: string, actorId: string, accountAgentId: string) {
    if (!accountAgentId) throw new BadRequestException('accountAgentId is required');
    const actor = await this.requireReviewActor(actorId);
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) throw new NotFoundException(`Business '${businessId}' not found`);
    await this.assertTeamLeadOwnsBusiness(actor, business.leadCreatedByStaffId, business.accountAgentId);
    if (business.verificationStatus !== 'verified') {
      throw new BadRequestException('Only a verified business can have its account agent reassigned');
    }
    const fieldAgent = await this.prisma.staff.findUnique({ where: { id: accountAgentId } });
    if (!fieldAgent) throw new NotFoundException('Account agent not found');
    await this.assertTeamLeadPicksOwnAgent(actor, fieldAgent.id);
    if (fieldAgent.city !== business.city) {
      throw new BadRequestException('The account agent must work in the business city');
    }
    this.assertAvailableFieldAgent(fieldAgent, this.clock.now());

    const assignedAt = this.clock.now();
    const updated = await this.prisma.business.update({
      where: { id: businessId },
      data: { accountAgentId, accountAgentAssignedAt: assignedAt },
    });
    await this.logAccountAgentSet(business, { actorId, accountAgentId, assignedAt, action: 'business.account_agent_reassigned' });
    return updated;
  }

  /**
   * Field redesign fix S1 (Master Guide rev 192, "Fixes after the end-to-end check"):
   * when a verification visit completes and the business has no account agent, the
   * field agent who verified it becomes its account agent (the screen tells him so).
   * Set only while nobody holds it (never takes a business from another agent); the
   * Team Lead's approval later keeps him (it defaults to the verifying agent). Run
   * inside the visit's own transaction; call {@link logAccountAgentSet} after it.
   * Returns the assignment time when it was set, else null.
   */
  async takeAccountAgentAfterVerification(
    tx: Prisma.TransactionClient,
    businessId: string,
    staffId: string,
  ): Promise<Date | null> {
    const assignedAt = this.clock.now();
    const set = await tx.business.updateMany({
      where: { id: businessId, accountAgentId: null },
      data: { accountAgentId: staffId, accountAgentAssignedAt: assignedAt },
    });
    return set.count === 1 ? assignedAt : null;
  }

  /** The audit row (the account agent's history) for every change of a business's account agent. */
  async logAccountAgentSet(
    business: { code: string; city: string; accountAgentId: string | null },
    change: { actorId: string; accountAgentId: string; assignedAt: Date; action: string; reason?: string },
  ) {
    await this.auditService.log({
      actorId: change.actorId,
      action: change.action,
      entityType: 'business',
      entityCode: business.code,
      before: { accountAgentId: business.accountAgentId },
      after: { accountAgentId: change.accountAgentId, accountAgentAssignedAt: change.assignedAt.toISOString() },
      changedFields: ['accountAgentId', 'accountAgentAssignedAt'],
      ...(change.reason ? { reason: change.reason } : {}),
      city: business.city,
    });
  }

  private async suggestFieldAgent(business: {
    city: string;
    latitude: number | null;
    longitude: number | null;
  }): Promise<string | null> {
    if (business.latitude === null || business.longitude === null) return null;
    const now = this.clock.now();
    const parts = getCalendarPartsInTimezone(now, 'Asia/Kolkata');
    const nextDate = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 1));
    const nextParts = getCalendarPartsInTimezone(nextDate, 'Asia/Kolkata');
    const start = localCalendarToUtc(parts.year, parts.month, parts.day, 0, 0, 0, 0, 'Asia/Kolkata');
    const end = localCalendarToUtc(nextParts.year, nextParts.month, nextParts.day, 0, 0, 0, 0, 'Asia/Kolkata');
    const fieldAgents = await this.prisma.staff.findMany({
      where: {
        role: 'field_agent',
        status: 'active',
        city: business.city,
        lockedByStaffId: null,
        OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }],
        checkIns: { some: { checkedInAt: { gte: start, lt: end } } },
      },
      select: { id: true },
    });
    if (fieldAgents.length === 0) return null;
    const staffIds = fieldAgents.map(({ id }) => id);
    const [checkIns, visits] = await Promise.all([
      this.prisma.fieldCheckIn.findMany({
        where: { staffId: { in: staffIds }, checkedInAt: { gte: start, lt: end } },
        select: { staffId: true, latitude: true, longitude: true, checkedInAt: true },
      }),
      this.prisma.businessVisit.findMany({
        where: {
          staffId: { in: staffIds },
          visitedAt: { gte: start, lt: end },
          business: { city: business.city },
        },
        select: { staffId: true, latitude: true, longitude: true, visitedAt: true },
      }),
    ]);
    const latest = new Map<string, { latitude: number; longitude: number; at: Date }>();
    for (const position of [
      ...checkIns.map((row) => ({ ...row, at: row.checkedInAt })),
      ...visits.map((row) => ({ ...row, at: row.visitedAt })),
    ]) {
      if (!position.staffId) continue;
      const previous = latest.get(position.staffId);
      if (!previous || position.at > previous.at) {
        latest.set(position.staffId, {
          latitude: position.latitude,
          longitude: position.longitude,
          at: position.at,
        });
      }
    }
    return fieldAgents
      .map(({ id }) => {
        const position = latest.get(id);
        return {
          id,
          distance: position
            ? calculateHaversineDistanceMeters(
                business.latitude!,
                business.longitude!,
                position.latitude,
                position.longitude,
              )
            : Number.POSITIVE_INFINITY,
        };
      })
      .filter(({ distance }) => Number.isFinite(distance))
      .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id))[0]?.id ?? null;
  }

  private async requireReviewActor(actorId: string): Promise<Staff> {
    const actor = await this.prisma.staff.findUnique({ where: { id: actorId } });
    if (!actor) throw new NotFoundException(`Staff '${actorId}' not found`);
    if (!['team_lead', 'manager', 'ceo'].includes(actor.role)) {
      throw new ForbiddenException('Only a Team Lead, Manager or CEO may manage business verification');
    }
    if (actor.status !== 'active' || this.isLocked(actor, this.clock.now())) {
      throw new ForbiddenException('Only active, unlocked staff may manage verification');
    }
    return actor;
  }

  private async assertTeamLeadOwnsBusiness(
    actor: Staff,
    leadCreatedByStaffId: string | null,
    accountAgentId: string | null,
  ) {
    if (actor.role !== 'team_lead') return;
    // The business's team (businessOwners): the account agent's, else the lead
    // creator's while there is no account agent (owner decision, rev 170).
    if (!(await new OwnTeam(this.prisma).ownsBusiness(actor.id, { accountAgentId, leadCreatedByStaffId }))) {
      throw new ForbiddenException('Team Leads may only review businesses from their own team');
    }
  }

  /**
   * A Team Lead gives a visit or an account only to a field agent of their own
   * team (OwnTeam), as on /team-lead/businesses/:id/move. Managers and the CEO
   * pick anyone available.
   */
  private async assertTeamLeadPicksOwnAgent(actor: Staff, staffId: string) {
    if (actor.role !== 'team_lead') return;
    if (staffId === actor.id || !(await new OwnTeam(this.prisma).includes(actor.id, staffId))) {
      throw new ForbiddenException('A Team Lead can choose only a field agent from their own team');
    }
  }

  private assertAvailableFieldAgent(staff: Staff, now: Date) {
    if (staff.role !== 'field_agent' || staff.status !== 'active' || this.isLocked(staff, now)) {
      throw new ForbiddenException('An active, unlocked field agent is required');
    }
  }

  private isLocked(staff: Staff, now: Date): boolean {
    return Boolean(staff.lockedByStaffId) || Boolean(staff.lockedUntil && staff.lockedUntil > now);
  }
}

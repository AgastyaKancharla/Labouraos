import { googleListingState } from '../business/google-listing';
import { agentSeesFullBusiness, agentViewerFor, businessForViewer } from '../business/business-agent-view';
import { areaKmByName } from '../vacancy/travel-distance';
import { SIGNED_AGREEMENT, noCheckLeft } from '../business/business-candidate-access';
import { isHouseholdBusiness } from '../business/business-auto-check.service';
import { ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { refundGuaranteeDeadline } from '../../common/money/money';
import { PAID_WAITING_ID } from '../job-seeker/job-seeker.status';
import { RBAC_MATRIX, Role } from '../../common/rbac/rbac.types';
import { OwnTeam, businessOwners, businessesOwnedBy } from '../../common/rbac/own-team';
import { managerRecordWheres, managerTreeIds } from '../../common/rbac/manager-scope';
import { JobSeekerService } from '../job-seeker/job-seeker.service';
import { PricingService } from '../pricing/pricing.service';
import { ConsentClock } from '../consent/consent-clock';
import { tradeNameKey } from '../trade/trade.service';
import { JOB_SEEKER_CONSENT_PURPOSES, JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';
import { parseIndianMobile, phoneLast4, phoneSearchTerm } from '../../common/phone/indian-mobile';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { namesAlike, oneSlipAway } from './similar-number';
import { recordFullNumberSearch } from '../../common/phone/full-number-search';
import { AuditService } from '../../common/audit/audit.service';
import { readPublicLinkPhone } from '../../common/public-link-store.service';
import { AreaService } from '../area/area.service';
import { areaAutoFillMaxMeters } from '../business/area-auto-fill';
import { LegalDocumentService } from '../legal/legal-document.service';
import { RegistrationStepsPolicy } from '../registration-steps/registration-steps.policy';

/**
 * Read endpoints for the call agent console's registration screens
 * (designs CA08–CA15). Every answer passes through PiiMaskingInterceptor
 * in the controller: phone numbers keep only the last 4 digits for every
 * role except the CEO, and a Manager never receives a money figure.
 */
export type StepState = 'done' | 'in_progress' | 'stuck' | 'not_started';

export interface ScreenActor {
  id: string;
  role: string;
}

const IST_OFFSET_MS = 330 * 60 * 1000;

/** Whole years between an IST birthday and an instant, as people count age. */
export function ageInYears(dateOfBirth: Date, now: Date): number {
  const today = new Date(now.getTime() + IST_OFFSET_MS);
  let age = today.getUTCFullYear() - dateOfBirth.getUTCFullYear();
  const monthDiff = today.getUTCMonth() - dateOfBirth.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getUTCDate() < dateOfBirth.getUTCDate())) age -= 1;
  return age;
}


function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function relationFrom(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const relation = (metadata as Record<string, unknown>).relation;
  return typeof relation === 'string' ? relation : null;
}

@Injectable()
export class ScreensCallRegistrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobSeekers: JobSeekerService,
    private readonly pricing: PricingService,
    private readonly clock: ConsentClock,
    private readonly areas: AreaService,
    @Optional() private readonly legal?: LegalDocumentService,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly registrationSteps?: RegistrationStepsPolicy,
  ) {
    this.team = new OwnTeam(prisma);
  }

  /** A Team Lead's own team (the one shared definition, OwnTeam). */
  private readonly team: OwnTeam;

  /**
   * Areas list for every registration form (the pincode fills the city), read
   * from the Areas list the CEO and Managers manage (C-Pricing-Areas), plus
   * the Settings values the read-aloud scripts quote (CA08, CA13, CA15): the
   * ₹499 fee, the placement-fee percentage, GST, the referral reward and the
   * guarantee periods, from the current PricingPolicy so the scripts never
   * hard-code them. A Manager gets the rupee amounts stripped like every
   * other money field.
   */
  async options() {
    const [areas, policy] = await Promise.all([this.areas.options(), this.pricing.current()]);
    return {
      city: 'Bengaluru',
      areas,
      // Guide (14 Nov): the form fills the area in from the map pin when an
      // area's centre is within this distance; otherwise the agent picks it.
      areaAutoFillMaxMeters: areaAutoFillMaxMeters(policy),
      scriptTerms: {
        // The CEO switch `registration_selfie_id`: off means the call agent's script leaves out the selfie and ID steps.
        registrationSelfieId: this.registrationSteps ? await this.registrationSteps.switchOn() : true,
        activationFeePaise: policy.activationFeePaise,
        referralPayoutPaise: policy.referralPayoutPaise,
        placementFeePercent: policy.placementFeePercent,
        gstPercent: policy.gstPercent,
        jobSeekerGuaranteeDays: policy.jobSeekerGuaranteeDays,
        replacementWindowDays: policy.replacementWindowDays,
        maxFreeReplacements: policy.maxFreeReplacements,
        noBypassMonths: policy.noBypassMonths,
        noBypassPenaltyPercent: policy.noBypassPenaltyPercent,
        // 3 Dec 2026: the business script quotes the ₹499 first hire (business agreement 1.3, clauses 7.0, 7.0A).
        firstHireFeePaise: policy.firstHireFeePaise,
        firstHireRefundDays: policy.firstHireRefundDays,
        firstHireRefundTurnDowns: policy.firstHireRefundTurnDowns,
      },
    };
  }

  private async findSeeker(ref: string) {
    const seeker = await this.prisma.jobSeeker.findFirst({
      where: isUuid(ref) ? { id: ref } : { code: ref },
      include: { trades: { orderBy: { isPrimary: 'desc' } } },
    });
    if (!seeker) throw new NotFoundException(`Job seeker '${ref}' not found`);
    return seeker;
  }

  /** CA08b / CA08c / CA08f: the saved summary and the live step panel. */
  async jobSeeker(ref: string) {
    const seeker = await this.findSeeker(ref);
    const now = this.clock.now();
    const [registration, payment, paymentLinks, consents, listedTrades, policy, terms] = await Promise.all([
      this.jobSeekers.getRegistrationStatus(seeker.id),
      this.prisma.payment.findFirst({
        where: { jobSeekerId: seeker.id, type: 'activation' },
        orderBy: { createdAt: 'desc' },
        select: { status: true, payerUtrHint: true, confirmedAt: true },
      }),
      this.prisma.publicLink.findMany({
        where: { purpose: 'payment_only', subjectType: 'job_seeker', subjectId: seeker.id },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { phone: true, metadata: true, usedAt: true, revokedAt: true, expiresAt: true, createdAt: true },
      }),
      this.prisma.consent.findMany({
        where: { subjectType: 'job_seeker', subjectId: seeker.id, granted: true, withdrawnAt: null },
        select: { purpose: true },
      }),
      this.prisma.trade.findMany({ where: { active: true }, select: { nameKey: true } }),
      this.pricing.current(),
      // Which terms version he accepted (legal documents v1.1, rev 176), on the scoped status screen.
      this.legal ? this.legal.status('job_seeker', seeker.id) : Promise.resolve(null),
    ]);
    const listed = new Set(listedTrades.map((trade) => trade.nameKey));
    const given = new Set(consents.map((consent) => consent.purpose));
    const paymentStep = registration.steps.payment;
    const paymentState =
      paymentStep.state !== 'done' && payment?.status === 'pending' && payment.payerUtrHint ? 'confirming' : paymentStep.state;
    const otherPayerLink = paymentLinks[0] ?? null;
    const paid = Boolean(seeker.paymentReceivedAt);
    const steps = registration.steps;
    // Rev 211: Consent → Selfie → Payment → ID check; paid but no passed ID is "Paid, waiting for ID".
    const stage = seeker.status === PAID_WAITING_ID
      ? 'paid_waiting_id'
      : paid && steps.payment.state === 'done'
        ? 'active'
        : registration.registrationLinkExpiresAt || [steps.consent, steps.selfie, steps.idCheck].some((s) => s.state !== 'not_started')
          ? 'in_progress'
          : 'registered';
    // Owner, 21 Dec 2026: on a consent-only link the selfie and ID check are not asked, so they are never the next step.
    const nextStep = steps.consent.state !== 'done'
      ? 'consent'
      : registration.selfieIdRequired && steps.selfie.state !== 'done'
        ? 'selfie'
        : steps.payment.state !== 'done'
          ? 'payment'
          : registration.selfieIdRequired && steps.idCheck.state !== 'done'
            ? 'id_check'
            : 'complete';
    return {
      id: seeker.id,
      code: seeker.code,
      name: seeker.name,
      age: seeker.dateOfBirth ? ageInYears(seeker.dateOfBirth, now) : null,
      gender: seeker.gender,
      phone: seeker.phone,
      phoneVerifiedAt: seeker.phoneVerified ? seeker.createdAt : null,
      messageLanguage: seeker.messageLanguage,
      locality: seeker.locality,
      travelDistanceKm: seeker.travelDistanceKm,
      preferredLocalities: seeker.preferredLocalities,
      preferredAreaKm: areaKmByName(seeker.preferredAreaKm, seeker.preferredLocalities ?? []),
      anywhereInCity: seeker.anywhereInCity ?? false,
      shiftPreference: seeker.shiftPreference,
      salaryPeriod: seeker.salaryPeriod,
      minSalary: seeker.minSalary,
      maxSalary: seeker.maxSalary,
      trades: seeker.trades.map((trade) => ({
        trade: trade.trade,
        yearsExperience: trade.yearsExperience,
        isPrimary: trade.isPrimary,
        listed: listed.has(tradeNameKey(trade.trade)),
      })),
      status: seeker.status,
      stage,
      nextStep,
      steps: { ...steps, payment: { ...paymentStep, state: paymentState } },
      consent: {
        requiredGiven: JOB_SEEKER_REQUIRED_CONSENT_PURPOSES.filter((purpose) => given.has(purpose)).length,
        requiredTotal: JOB_SEEKER_REQUIRED_CONSENT_PURPOSES.length,
        promotions: given.has('promotions'),
      },
      terms: terms
        ? { currentVersion: terms.currentVersion, acceptedVersion: terms.acceptedVersion, needsReconsent: terms.needsReconsent }
        : null,
      registrationLinkExpiresAt: registration.registrationLinkExpiresAt,
      latestLink: registration.latestLink,
      selfieIdRequired: registration.selfieIdRequired,
      // How long a payment-only link works (Settings, 15 minutes by default).
      paymentOnlyLinkMinutes: registration.paymentOnlyLink.validMinutes,
      paymentOnlyLink: otherPayerLink
        ? {
            payerPhone: readPublicLinkPhone(otherPayerLink.phone),
            relation: relationFrom(otherPayerLink.metadata),
            sentAt: otherPayerLink.createdAt,
            expiresAt: otherPayerLink.expiresAt,
            live: !otherPayerLink.usedAt && !otherPayerLink.revokedAt && otherPayerLink.expiresAt > now,
            used: Boolean(otherPayerLink.usedAt),
          }
        : null,
      paymentConfirmedAt: payment?.confirmedAt ?? null,
      paymentReceivedAt: seeker.paymentReceivedAt,
      // 3 Dec 2026: the same rule as the call agent profile's editLocked: money is involved (he has
      // paid), so agents can't edit and a Team Lead corrects. The panel shows text, not "Edit details".
      editLocked: paid,
      // Rev 211: the 30 days run from guaranteeStartsAt (paid and ID passed).
      guaranteeStartsAt: seeker.guaranteeStartsAt,
      guaranteeEndsAt: seeker.guaranteeStartsAt
        ? refundGuaranteeDeadline(seeker.guaranteeStartsAt, policy.jobSeekerGuaranteeDays)
        : null,
    };
  }

  /** CA08d: a read-only copy of what the job seeker agreed to. */
  async signedConsent(ref: string) {
    const seeker = await this.findSeeker(ref);
    const records = await this.prisma.consent.findMany({
      where: { subjectType: 'job_seeker', subjectId: seeker.id },
      orderBy: { createdAt: 'desc' },
    });
    const latest = new Map<string, (typeof records)[number]>();
    for (const record of records) if (!latest.has(record.purpose)) latest.set(record.purpose, record);
    const granted = [...latest.values()].filter((record) => record.granted && record.grantedAt);
    const base = { jobSeekerId: seeker.id, code: seeker.code, name: seeker.name };
    if (granted.length === 0) return { ...base, signed: false as const };

    const newest = granted.reduce((a, b) => ((a.grantedAt as Date) > (b.grantedAt as Date) ? a : b));
    const givenAt = newest.grantedAt as Date;
    const [otp, call] = await Promise.all([
      newest.otpRequestId
        ? this.prisma.otpSession.findUnique({
            where: { requestId: newest.otpRequestId },
            select: { verified: true, usedAt: true, updatedAt: true },
          })
        : null,
      this.prisma.callRecord.findFirst({
        where: { subjectType: 'job_seeker', subjectId: seeker.id, answered: true, startedAt: { lte: givenAt } },
        orderBy: { startedAt: 'desc' },
        select: { startedAt: true, recordingStoragePath: true, staff: { select: { name: true } } },
      }),
    ]);
    return {
      ...base,
      signed: true as const,
      purposes: JOB_SEEKER_CONSENT_PURPOSES.map((purpose) => {
        const record = latest.get(purpose);
        return {
          purpose,
          required: (JOB_SEEKER_REQUIRED_CONSENT_PURPOSES as readonly string[]).includes(purpose),
          given: Boolean(record?.granted && !record.withdrawnAt),
          grantedAt: record?.granted ? record.grantedAt : null,
          withdrawnAt: record?.withdrawnAt ?? null,
        };
      }),
      givenAt,
      otpPhone: seeker.phone,
      otpVerifiedAt: otp?.verified ? (otp.usedAt ?? otp.updatedAt) : null,
      language: newest.language,
      noticeVersion: newest.noticeVersion,
      method: newest.method,
      explainedOnCall: call
        ? { staffName: call.staff?.name ?? null, at: call.startedAt, recorded: Boolean(call.recordingStoragePath) }
        : null,
    };
  }

  /**
   * CA08x / CA13 / CA15: the record behind "Already registered — open it".
   * The OTP send answers only the type and code; this adds the name, when
   * it was registered and by whom, for a record the caller may read.
   */
  async record(code: string, actor: ScreenActor) {
    const upper = code.trim().toUpperCase();
    if (upper.startsWith('JS-')) {
      const seeker = await this.prisma.jobSeeker.findUnique({
        where: { code: upper },
        select: { id: true, code: true, name: true, createdAt: true, registeredByStaffId: true, registeredBy: { select: { name: true } } },
      });
      if (!seeker) throw new NotFoundException(`Record '${code}' not found`);
      await this.assertCanRead('job_seeker', [seeker.registeredByStaffId], actor);
      return { type: 'job_seeker', id: seeker.id, code: seeker.code, name: seeker.name, registeredAt: seeker.createdAt, registeredBy: seeker.registeredBy?.name ?? null };
    }
    if (upper.startsWith('BZ-')) {
      const business = await this.prisma.business.findUnique({
        where: { code: upper },
        select: { id: true, code: true, name: true, createdAt: true, accountAgentId: true, leadCreatedByStaffId: true },
      });
      if (!business) throw new NotFoundException(`Record '${code}' not found`);
      await this.assertCanRead('business', businessOwners(business), actor);
      const creator = business.leadCreatedByStaffId
        ? await this.prisma.staff.findUnique({ where: { id: business.leadCreatedByStaffId }, select: { name: true } })
        : null;
      return { type: 'business', id: business.id, code: business.code, name: business.name, registeredAt: business.createdAt, registeredBy: creator?.name ?? null };
    }
    if (upper.startsWith('RF-')) {
      const referral = await this.prisma.referral.findUnique({
        where: { code: upper },
        select: { id: true, code: true, name: true, createdAt: true, registeredByStaffId: true },
      });
      if (!referral) throw new NotFoundException(`Record '${code}' not found`);
      await this.assertCanRead('referral', [referral.registeredByStaffId], actor);
      return { type: 'referral', id: referral.id, code: referral.code, name: referral.name, registeredAt: referral.createdAt, registeredBy: null };
    }
    throw new NotFoundException(`Record '${code}' not found`);
  }

  private async assertCanRead(resource: 'job_seeker' | 'business' | 'referral', owners: Array<string | null>, actor: ScreenActor) {
    const rule = RBAC_MATRIX[actor.role as Role]?.[resource]?.read;
    if (!rule?.allowed) throw new ForbiddenException('You cannot open this record');
    const ownerIds = owners.filter((owner): owner is string => Boolean(owner));
    if (actor.role === 'manager') {
      // A Manager: his reporting tree's records and those with no owner yet (AGENTS.md §7, rev 182).
      if (ownerIds.length === 0) return;
      const tree = await managerTreeIds(this.prisma, actor.id);
      if (ownerIds.some((id) => tree.includes(id))) return;
      throw new NotFoundException('Record not found');
    }
    if (rule.scope === 'all') return;
    if (ownerIds.includes(actor.id)) return;
    if (rule.scope === 'own_team' && actor.role === 'team_lead' && (await this.team.includesAny(actor.id, ownerIds))) {
      return;
    }
    throw new ForbiddenException('You cannot open this record');
  }

  /**
   * "Referred by": a partner found by RF- ID or by their mobile number. A Team
   * Lead finds only partners their own team registered (owner rule, 14 Nov).
   */
  async findReferralPartner(query: string, actor?: ScreenActor) {
    const q = (query ?? '').trim();
    if (!q) return null;
    // A full number in any spelling (9876543210, +91 98765 43210, 09876543210) finds the
    // partner saved as +919876543210.
    const phoneTerm = phoneSearchTerm(q);
    const where = /^rf-/i.test(q)
      ? { code: q.toUpperCase() }
      : phoneTerm?.kind === 'exact'
        ? { phone: { in: phoneTerm.values } }
        : null;
    if (!where) return null;
    if (phoneTerm?.kind === 'exact') await this.auditFullNumberSearch(actor, 'find_referral_partner', q);
    const scope = actor?.role === 'team_lead'
      ? { registeredByStaffId: { in: await this.team.memberIds(actor.id) } }
      : actor?.role === 'manager'
        ? (await managerRecordWheres(this.prisma, actor.id)).referral
        : {};
    const partner = await this.prisma.referral.findFirst({ where: { ...where, ...scope }, select: { id: true, code: true, name: true, phone: true } });
    return partner ?? null;
  }

  /** CA09: pick the business by name, BZ- ID or the last digits of its number. */
  async searchBusinesses(query: string, actor?: ScreenActor) {
    const q = (query ?? '').trim();
    if (q.length < 2) return [];
    const phoneTerm = phoneSearchTerm(q);
    if (phoneTerm?.kind === 'exact') await this.auditFullNumberSearch(actor, 'search_businesses', q);
    // A Team Lead reads only their own team's businesses (People and roles).
    // A Manager: his reporting tree's businesses and those with no owner yet (AGENTS.md §7, rev 182).
    const teamScope = actor?.role === 'team_lead'
      ? await this.teamScope(actor.id)
      : actor?.role === 'manager'
        ? (await managerRecordWheres(this.prisma, actor.id)).business
        : null;
    const rows = await this.prisma.business.findMany({
      where: {
        ...(teamScope ? { AND: [teamScope] } : {}),
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { code: { equals: q.toUpperCase() } },
          // A full number in any spelling matches exactly; exactly 4 digits match the last 4 (AC-2).
          ...(phoneTerm?.kind === 'exact' ? [{ phone: { in: phoneTerm.values } }] : []),
          ...(phoneTerm?.kind === 'last4' ? [{ phone: { endsWith: phoneTerm.digits } }] : []),
        ],
      },
      orderBy: { name: 'asc' },
      take: 10,
      select: {
        id: true, code: true, name: true, locality: true, verificationStatus: true, inPersonOnboardedAt: true,
        pausedAt: true, additionalContactName: true, contactRole: true, pincode: true, latitude: true, longitude: true,
        autoCheckReasons: true, appCheckStatus: true, ...SIGNED_AGREEMENT,
        branches: { select: { id: true, name: true, locality: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      locality: row.locality,
      verificationStatus: row.verificationStatus,
      canShowCandidates: (row.verificationStatus === 'verified' || Boolean(row.inPersonOnboardedAt) || noCheckLeft(row, row.agreements.length > 0)) && !row.pausedAt,
      contactName: row.additionalContactName,
      contactRole: row.contactRole,
      branches: row.branches,
      // 22 Nov: CA15 takes a business partner's area, pincode and pin from the business.
      pincode: row.pincode,
      hasPin: row.latitude !== null && row.longitude !== null,
    }));
  }

  /** AC-2: a lookup by full number is audited and limited per staff member. */
  private async auditFullNumberSearch(actor: ScreenActor | undefined, screen: string, phone: string) {
    if (!actor || !this.audit) return;
    await recordFullNumberSearch(this.prisma, this.audit, actor, screen, phone);
  }

  private async teamScope(teamLeadId: string) {
    const ids = await this.team.memberIds(teamLeadId);
    return businessesOwnedBy(ids);
  }

  /** CA13b: what is left before candidates can be shown, and the draft vacancies. */
  async business(ref: string, actor?: { sub: string; role: string }) {
    const found = await this.prisma.business.findFirst({
      where: isUuid(ref) ? { id: ref } : { code: ref },
      include: {
        agreements: { orderBy: { signedAt: 'desc' }, take: 1, select: { signedAt: true, signedName: true, signedRole: true } },
        visits: { orderBy: { visitedAt: 'desc' }, take: 1, select: { visitedAt: true } },
        visitAssignments: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { status: true, createdAt: true, suggestedStaff: { select: { name: true } }, assignedStaff: { select: { name: true } } },
        },
        vacancies: {
          where: { status: { in: ['draft', 'awaiting_confirmation'] } },
          orderBy: { createdAt: 'asc' },
          select: { id: true, code: true, tradeSkill: true, headcount: true, salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true, startDate: true, status: true },
        },
      },
    });
    if (!found) throw new NotFoundException(`Business '${ref}' not found`);
    // M2: an agent sees the owner's name and the signed agreement's names only of businesses they hold.
    const viewer = actor ? await agentViewerFor(this.prisma, actor.sub, actor.role) : null;
    const full = !viewer || agentSeesFullBusiness(found, viewer);
    const business = viewer ? businessForViewer(found, viewer) : found;
    const now = this.clock.now();
    const link = await this.prisma.publicLink.findFirst({
      where: { purpose: 'business_agreement', subjectType: 'business', subjectId: business.id },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, expiresAt: true, usedAt: true, revokedAt: true },
    });
    const agreement = found.agreements[0];
    const visit = business.visits[0];
    const assignment = business.visitAssignments[0];
    const status = business.verificationStatus ?? 'lead';
    const linkLive = Boolean(link && !link.usedAt && !link.revokedAt && link.expiresAt > now);
    const verified = status === 'verified' || Boolean(business.inPersonOnboardedAt);
    const step = (state: StepState, extra: Record<string, unknown> = {}) => ({ state, ...extra });
    return {
      id: business.id,
      code: business.code,
      name: business.name,
      contactName: business.additionalContactName ?? business.ownerName,
      contactRole: business.contactRole,
      contactLanguage: business.contactLanguage,
      phone: business.phone,
      verificationStatus: status,
      paused: Boolean(business.pausedAt),
      steps: {
        phone: step(business.phoneVerified ? 'done' : 'not_started', { time: business.phoneVerified ? business.createdAt : null }),
        agreement: agreement
          ? step('done', { time: agreement.signedAt, signedName: full ? agreement.signedName : null, signedRole: full ? agreement.signedRole : null })
          : linkLive
            ? step('in_progress', { time: link?.createdAt ?? null, expiresAt: link?.expiresAt ?? null })
            : step(link ? 'stuck' : 'not_started', { time: link?.createdAt ?? null, reason: link ? 'link_expired' : null }),
        visit: visit
          ? step('done', { time: visit.visitedAt })
          : assignment
            ? step('in_progress', {
                time: assignment.createdAt,
                suggestedStaffName: assignment.suggestedStaff?.name ?? null,
                assignedStaffName: assignment.assignedStaff?.name ?? null,
              })
            : step('not_started'),
        teamLeadApproval: status === 'verified'
          ? step('done', { time: business.verifiedAt })
          : status === 'rejected'
            ? step('stuck', { reason: 'rejected' })
            : status === 'pending_tl_check'
              ? step('in_progress')
              : step('not_started'),
        verified: step(verified ? 'done' : 'not_started', { time: business.verifiedAt ?? business.inPersonOnboardedAt }),
        // 25 Nov (rev 211–212, B5): every business but a household is checked automatically after signing
        // (no visit); a failed check goes to the Team Lead with its reasons.
        autoCheck: found.autoCheckStatus === 'passed'
          ? step('done', { time: found.autoCheckedAt })
          : found.autoCheckStatus === 'failed'
            ? step('stuck', { time: found.autoCheckedAt, smallBusiness: found.verificationPath === 'small_business' })
            : step(agreement ? 'in_progress' : 'not_started'),
      },
      household: isHouseholdBusiness(found.businessType),
      // 27 Dec 2026: a warning for staff only (google-listing.ts).
      googleListing: googleListingState(found),
      draftVacancies: business.vacancies.map((vacancy) => ({
        id: vacancy.id,
        code: vacancy.code,
        trade: vacancy.tradeSkill,
        headcount: vacancy.headcount,
        salaryMinPaise: vacancy.salaryMinPaise,
        salaryMaxPaise: vacancy.salaryMaxPaise,
        salaryPeriod: vacancy.salaryPeriod,
        startDate: vacancy.startDate,
        status: vacancy.status,
      })),
    };
  }

  /**
   * Owner, 31 Dec 2026: is this number typed right? Two warnings, never a refusal: the number of the agent's own call this
   * registration comes from is another one, or a saved person or a recent chat with the same name is one typing slip away.
   */
  async numberCheck(actor: ScreenActor, input: { mobile?: unknown; name?: unknown; callId?: unknown }) {
    const mobile = parseIndianMobile(typeof input?.mobile === 'string' ? input.mobile : '');
    if (!mobile) return { callLast4: null, similar: [] };
    const name = typeof input.name === 'string' ? input.name.slice(0, 120) : '';
    const call = typeof input.callId === 'string' && isUuid(input.callId)
      ? await this.prisma.callRecord.findFirst({ where: { id: input.callId, staffId: actor.id, subjectId: null }, select: { customerPhoneHash: true, dialledPhoneLast4: true } })
      : null;
    const near = oneSlipAway(mobile).flatMap((n) => [`+91${n}`, n]);
    const recent = new Date(this.clock.now().getTime() - 24 * 60 * 60 * 1000);
    const [seekers, businesses, chats] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { phone: { in: near }, anonymisedAt: null }, select: { code: true, name: true, phone: true }, take: 20 }),
      this.prisma.business.findMany({ where: { phone: { in: near }, anonymisedAt: null }, select: { code: true, name: true, ownerName: true, phone: true }, take: 20 }),
      this.prisma.whatsAppConversation.findMany({ where: { phone: { in: near }, subjectId: null }, select: { profileName: true, phone: true, lastInboundAt: true }, take: 20 }),
    ]);
    return {
      // Only a call that carries its number can be compared; the last 4 digits are what the agent's call list shows.
      callLast4: call?.customerPhoneHash && call.customerPhoneHash !== phoneProofHash(mobile) ? call.dialledPhoneLast4 ?? '????' : null,
      similar: [
        ...seekers.filter((s) => namesAlike(name, s.name)).map((s) => ({ type: 'job_seeker' as const, code: s.code, name: s.name, last4: phoneLast4(s.phone) })),
        ...businesses.filter((b) => namesAlike(name, b.name) || namesAlike(name, b.ownerName)).map((b) => ({ type: 'business' as const, code: b.code, name: b.name, last4: phoneLast4(b.phone) })),
        // Someone who wrote in the last day may use a nickname on WhatsApp, so there the number alone is enough.
        ...chats
          .filter((c) => namesAlike(name, c.profileName) || (c.lastInboundAt !== null && c.lastInboundAt >= recent))
          .map((c) => ({ type: 'chat' as const, code: null, name: c.profileName, last4: phoneLast4(c.phone) })),
      ].slice(0, 3),
    };
  }

  /** CA15b: the partner's header; the steps come from /referrals/:id/registration-status. */
  async referral(ref: string) {
    const referral = await this.prisma.referral.findFirst({
      where: isUuid(ref) ? { id: ref } : { code: ref },
      select: { id: true, code: true, name: true, phone: true, phoneVerified: true, createdAt: true, type: true, language: true },
    });
    if (!referral) throw new NotFoundException(`Referral partner '${ref}' not found`);
    const now = this.clock.now();
    const link = await this.prisma.publicLink.findFirst({
      where: { purpose: 'referral_registration', subjectType: 'referral', subjectId: referral.id },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, expiresAt: true, usedAt: true, revokedAt: true },
    });
    return {
      ...referral,
      phoneVerifiedAt: referral.phoneVerified ? referral.createdAt : null,
      registrationLink: link
        ? { sentAt: link.createdAt, expiresAt: link.expiresAt, live: !link.usedAt && !link.revokedAt && link.expiresAt > now }
        : null,
    };
  }
}

import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { Prisma, PricingPolicy } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { firstPaymentPrices } from './first-payment-price';
import { QUALITY_SETTING_RANGES } from '../screens-team-lead/quality';

export { PricingPolicy };

/**
 * The largest "fill in the area from GPS" distance the CEO can set. An area's
 * centre farther than this from a shop is never a sensible automatic guess.
 */
export const MAX_AREA_AUTO_FILL_METERS = 25_000;

/** How far ahead the go-live date may be set (about a year). */
export const GO_LIVE_MAX_DAYS_AHEAD = 366;

/** "YYYY-MM-DD" of an instant in IST. */
function istDayKey(at: Date): string {
  return new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/** A policy's go-live date as "YYYY-MM-DD" (stored as a calendar date), or null. */
export function goLiveDayOf(policy: { goLiveDate?: Date | null } | null | undefined): string | null {
  const date = policy?.goLiveDate;
  return date instanceof Date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : null;
}

/** Paid menstrual leave days a month the CEO may set (0 = off). */
export const MENSTRUAL_LEAVE_MIN_PER_MONTH = 0;
export const MENSTRUAL_LEAVE_MAX_PER_MONTH = 2;

/** Customer app sign-up tracker settings (PricingPolicy.signup*) and their allowed ranges; the database checks the same. */
export const SIGNUP_SETTING_RANGES: Record<string, [number, number]> = {
      signupFirstReminderMinutes: [1, 10080],
      signupSecondReminderMinutes: [1, 20160],
      signupBusinessCallMinutes: [1, 10080],
      signupPaymentStopWorkingMinutes: [1, 10080],
      signupMaxCallTries: [1, 10],
      signupCallTryDays: [1, 30],
      signupReengageDays: [1, 365],
      signupAreaClusterMin: [2, 100],
      signupStuckHours: [1, 720],
    };

@Injectable()
export class PricingService {
  private readonly logger = new Logger(PricingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  /** Inside a transaction pass its `client` (see IdService.generateCode). */
  async current(client: Pick<PrismaService, 'pricingPolicy'> = this.prisma): Promise<PricingPolicy> {
    const now = new Date();
    const policy = await client.pricingPolicy.findFirst({
      where: {
        effectiveFrom: { lte: now },
      },
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
    });

    if (!policy) {
      throw new Error('No active PricingPolicy found in database');
    }

    return policy;
  }

  /** Every price the first payment has had (first-payment-price.ts). */
  firstPaymentPrices(): Promise<number[]> {
    return firstPaymentPrices(this.prisma);
  }

  async getPolicy(): Promise<PricingPolicy> {
    return this.current();
  }

  async createVersion(
    updates: Partial<PricingPolicy>,
    actorId: string,
  ): Promise<PricingPolicy> {
    const before = await this.current();
    // "Still there?" (decided 21 Nov): 30 minutes by default, a CEO setting (for example 45).
    if (updates.idleAfterMinutes !== undefined && updates.idleAfterMinutes !== null) {
      const minutes = updates.idleAfterMinutes;
      if (!Number.isSafeInteger(minutes) || minutes < 5 || minutes > 120) {
        throw new BadRequestException('idleAfterMinutes ("Still there?" after) must be a whole number of minutes from 5 to 120');
      }
    }
    if (updates.areaAutoFillMaxMeters !== undefined && updates.areaAutoFillMaxMeters !== null) {
      const meters = updates.areaAutoFillMaxMeters;
      if (!Number.isSafeInteger(meters) || meters < 1 || meters > MAX_AREA_AUTO_FILL_METERS) {
        throw new BadRequestException(`areaAutoFillMaxMeters must be a whole number of metres from 1 to ${MAX_AREA_AUTO_FILL_METERS}`);
      }
    }

    // The first part of the registration fee is more than nothing and less than the whole fee (the balance is the difference).
    if ((updates.firstPaymentPaise ?? null) !== null || (updates.activationFeePaise ?? null) !== null) {
      const first = updates.firstPaymentPaise ?? before.firstPaymentPaise;
      const full = updates.activationFeePaise ?? before.activationFeePaise;
      if (!Number.isSafeInteger(first) || !Number.isSafeInteger(full) || first <= 0 || first >= full) {
        throw new BadRequestException('firstPaymentPaise (the first payment) must be a whole number of paise above 0 and below activationFeePaise (the full registration fee)');
      }
    }

    // M2 (rev 178): days an unpaid replacement salary difference may wait (the database allows 1–30).
    if (updates.upgradePaymentCancelDays !== undefined && updates.upgradePaymentCancelDays !== null) {
      const days = updates.upgradePaymentCancelDays;
      if (!Number.isSafeInteger(days) || days < 1 || days > 30) throw new BadRequestException('upgradePaymentCancelDays must be a whole number of days from 1 to 30');
    }

    // C2-13 (CEO check 5 Dec 2026): a percentage of a salary or a tax rate is 0–100.
    for (const field of ['placementFeePercent', 'gstPercent'] as const) {
      const value = (updates as Record<string, unknown>)[field];
      if (value === undefined || value === null) continue;
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 100) {
        throw new BadRequestException(`${field} must be a whole number from 0 to 100`);
      }
    }

    // 1 Dec 2026: the business's first hire (₹499), its refund days and the turn-downs that end the refund.
    for (const [field, min, max, words] of [
      ['firstHireFeePaise', 100, 10_000_000, 'paise (₹1 to ₹1,00,000)'],
      ['firstHireRefundDays', 1, 90, 'days from 1 to 90'],
      ['firstHireRefundTurnDowns', 1, 10, 'people from 1 to 10'],
      // Laboura app interviews (owner, 26 Dec 2026). A position already bought keeps what it was bought with.
      ['appSinglePlanPeople', 1, 10, 'people from 1 to 10'],
      ['appFullPlanPeople', 1, 10, 'people from 1 to 10'],
      ['appFreeRebookings', 0, 5, 'rebookings from 0 to 5'],
      ['appSeekerInterviews', 1, 10, 'interviews from 1 to 10'],
      ['appSeekerPayHours', 2, 168, 'hours from 2 to 168'],
    ] as const) {
      const value = (updates as Record<string, unknown>)[field];
      if (value === undefined || value === null) continue;
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
        throw new BadRequestException(`${field} must be a whole number of ${words}`);
      }
    }

    // Customer app sign-up tracker settings: whole numbers in a sane range, or null for the default.
    for (const [field, [min, max]] of Object.entries(SIGNUP_SETTING_RANGES)) {
      const value = (updates as Record<string, unknown>)[field];
      if (value === undefined || value === null) continue;
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
        throw new BadRequestException(`${field} must be a whole number from ${min} to ${max}`);
      }
    }

    // Menstrual leave a month (owner decision, 11 Dec 2026): 0 turns it off, 1 is the default, at most 2; null = the default in code.
    {
      const value = (updates as Record<string, unknown>).menstrualLeavePerMonth;
      if (value !== undefined && value !== null && (typeof value !== 'number' || !Number.isSafeInteger(value) || value < MENSTRUAL_LEAVE_MIN_PER_MONTH || value > MENSTRUAL_LEAVE_MAX_PER_MONTH)) {
        throw new BadRequestException(`menstrualLeavePerMonth must be a whole number from ${MENSTRUAL_LEAVE_MIN_PER_MONTH} to ${MENSTRUAL_LEAVE_MAX_PER_MONTH}`);
      }
    }

    // Audit feedback to agents (9 Dec 2026): the review window, the chat window and the three audit targets,
    // whole numbers in a sane range, or null for the default in quality.ts.
    for (const [field, [min, max]] of Object.entries(QUALITY_SETTING_RANGES)) {
      const value = (updates as Record<string, unknown>)[field];
      if (value === undefined || value === null) continue;
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
        throw new BadRequestException(`${field} must be a whole number from ${min} to ${max}`);
      }
    }

    const created = await this.prisma.pricingPolicy.create({
      data: {
        activationFeePaise: updates.activationFeePaise ?? before.activationFeePaise,
        firstPaymentPaise: updates.firstPaymentPaise ?? before.firstPaymentPaise,
        placementFeePercent: updates.placementFeePercent ?? before.placementFeePercent,
        gstPercent: updates.gstPercent ?? before.gstPercent,
        referralPayoutPaise: updates.referralPayoutPaise ?? before.referralPayoutPaise,
        jobSeekerGuaranteeDays: updates.jobSeekerGuaranteeDays ?? before.jobSeekerGuaranteeDays,
        offerReplyHours: updates.offerReplyHours ?? before.offerReplyHours,
        maxHits: updates.maxHits ?? before.maxHits,
        interviewResultDeadline: updates.interviewResultDeadline ?? before.interviewResultDeadline,
        interviewResultCloseHours: updates.interviewResultCloseHours ?? before.interviewResultCloseHours,
        interviewResultEscalateHours: updates.interviewResultEscalateHours ?? before.interviewResultEscalateHours,
        placementPaymentDueHours: updates.placementPaymentDueHours ?? before.placementPaymentDueHours,
        replacementWindowDays: updates.replacementWindowDays ?? before.replacementWindowDays,
        replacementSearchDays: updates.replacementSearchDays ?? before.replacementSearchDays,
        upgradePaymentCancelDays: updates.upgradePaymentCancelDays ?? before.upgradePaymentCancelDays,
        firstHireFeePaise: updates.firstHireFeePaise ?? before.firstHireFeePaise,
        firstHireRefundDays: updates.firstHireRefundDays ?? before.firstHireRefundDays,
        firstHireRefundTurnDowns: updates.firstHireRefundTurnDowns ?? before.firstHireRefundTurnDowns,
        appSinglePlanPeople: updates.appSinglePlanPeople ?? before.appSinglePlanPeople,
        appFullPlanPeople: updates.appFullPlanPeople ?? before.appFullPlanPeople,
        appFreeRebookings: updates.appFreeRebookings ?? before.appFreeRebookings,
        appSeekerInterviews: updates.appSeekerInterviews ?? before.appSeekerInterviews,
        appSeekerPayHours: updates.appSeekerPayHours ?? before.appSeekerPayHours,
        maxFreeReplacements: updates.maxFreeReplacements ?? before.maxFreeReplacements,
        maxReplacementRejections: updates.maxReplacementRejections ?? before.maxReplacementRejections,
        claimReportDays: updates.claimReportDays ?? before.claimReportDays,
        claimDecisionHours: updates.claimDecisionHours ?? before.claimDecisionHours,
        noBypassMonths: updates.noBypassMonths ?? before.noBypassMonths,
        noBypassPenaltyPercent: updates.noBypassPenaltyPercent ?? before.noBypassPenaltyPercent,
        payoutDetailsCoolingHours: updates.payoutDetailsCoolingHours ?? before.payoutDetailsCoolingHours,
        idleLogoutMinutes: updates.idleLogoutMinutes ?? before.idleLogoutMinutes,
        maxSessionMinutes: updates.maxSessionMinutes ?? before.maxSessionMinutes,
        loginCodeValidMinutes: updates.loginCodeValidMinutes ?? before.loginCodeValidMinutes,
        failedLoginLimit: updates.failedLoginLimit ?? before.failedLoginLimit,
        lockoutMinutes: updates.lockoutMinutes ?? before.lockoutMinutes,
        // Not used any more (owner decision, 5 Dec 2026: calls at any time of day); the
        // columns are kept (required, no default) and copied so nothing else changes.
        callingHoursStart: updates.callingHoursStart ?? before.callingHoursStart,
        callingHoursEnd: updates.callingHoursEnd ?? before.callingHoursEnd,
        duplicateBusinessRadiusMeters:
          updates.duplicateBusinessRadiusMeters ?? before.duplicateBusinessRadiusMeters,
        areaAutoFillMaxMeters: updates.areaAutoFillMaxMeters ?? before.areaAutoFillMaxMeters,
        consentWithdrawalCallWindowMinutes:
          updates.consentWithdrawalCallWindowMinutes ?? before.consentWithdrawalCallWindowMinutes,
        walkInStart: updates.walkInStart ?? before.walkInStart,
        walkInEnd: updates.walkInEnd ?? before.walkInEnd,
        shiftStart: updates.shiftStart ?? before.shiftStart,
        shiftEnd: updates.shiftEnd ?? before.shiftEnd,
        productionHoursFullDay: updates.productionHoursFullDay ?? before.productionHoursFullDay,
        halfDayBelowHours: updates.halfDayBelowHours ?? before.halfDayBelowHours,
        dayToleranceMinutes: updates.dayToleranceMinutes ?? before.dayToleranceMinutes,
        lateGraceMinutes: updates.lateGraceMinutes ?? before.lateGraceMinutes,
        shortBreakMinutes: updates.shortBreakMinutes ?? before.shortBreakMinutes,
        lunchMinutes: updates.lunchMinutes ?? before.lunchMinutes,
        idleAfterMinutes: updates.idleAfterMinutes ?? before.idleAfterMinutes,
        casualLeavePerMonth: updates.casualLeavePerMonth ?? before.casualLeavePerMonth,
        emergencyLeavePerMonth: updates.emergencyLeavePerMonth ?? before.emergencyLeavePerMonth,
        menstrualLeavePerMonth: updates.menstrualLeavePerMonth === undefined ? before.menstrualLeavePerMonth : updates.menstrualLeavePerMonth,
        refundPriorityWindowDays:
          updates.refundPriorityWindowDays ?? before.refundPriorityWindowDays,
        weeklyOffDays: updates.weeklyOffDays ?? before.weeklyOffDays,
        visitShortMinutes: updates.visitShortMinutes ?? before.visitShortMinutes,
        visitMaxTravelKmh: updates.visitMaxTravelKmh ?? before.visitMaxTravelKmh,
        visitSameSpotMeters: updates.visitSameSpotMeters ?? before.visitSameSpotMeters,
        visitNoOnboardingCount: updates.visitNoOnboardingCount ?? before.visitNoOnboardingCount,
        visitNoOnboardingDays: updates.visitNoOnboardingDays ?? before.visitNoOnboardingDays,
        matchPageSize: updates.matchPageSize ?? before.matchPageSize,
        salaryDaysPerMonth: updates.salaryDaysPerMonth ?? before.salaryDaysPerMonth,
        legalMinimumWageUnskilledPaise:
          updates.legalMinimumWageUnskilledPaise ?? before.legalMinimumWageUnskilledPaise,
        legalMinimumWageSemiSkilledPaise:
          updates.legalMinimumWageSemiSkilledPaise ?? before.legalMinimumWageSemiSkilledPaise,
        legalMinimumWageSkilledPaise:
          updates.legalMinimumWageSkilledPaise ?? before.legalMinimumWageSkilledPaise,
        legalMinimumWageHighlySkilledPaise:
          updates.legalMinimumWageHighlySkilledPaise ?? before.legalMinimumWageHighlySkilledPaise,
        legalMinimumWageZone2UnskilledPaise:
          updates.legalMinimumWageZone2UnskilledPaise ?? before.legalMinimumWageZone2UnskilledPaise,
        legalMinimumWageZone2SemiSkilledPaise:
          updates.legalMinimumWageZone2SemiSkilledPaise ?? before.legalMinimumWageZone2SemiSkilledPaise,
        legalMinimumWageZone2SkilledPaise:
          updates.legalMinimumWageZone2SkilledPaise ?? before.legalMinimumWageZone2SkilledPaise,
        legalMinimumWageZone2HighlySkilledPaise:
          updates.legalMinimumWageZone2HighlySkilledPaise ?? before.legalMinimumWageZone2HighlySkilledPaise,
        legalMinimumWageZone3UnskilledPaise:
          updates.legalMinimumWageZone3UnskilledPaise ?? before.legalMinimumWageZone3UnskilledPaise,
        legalMinimumWageZone3SemiSkilledPaise:
          updates.legalMinimumWageZone3SemiSkilledPaise ?? before.legalMinimumWageZone3SemiSkilledPaise,
        legalMinimumWageZone3SkilledPaise:
          updates.legalMinimumWageZone3SkilledPaise ?? before.legalMinimumWageZone3SkilledPaise,
        legalMinimumWageZone3HighlySkilledPaise:
          updates.legalMinimumWageZone3HighlySkilledPaise ?? before.legalMinimumWageZone3HighlySkilledPaise,
        legalMinimumWageEffectiveFrom: updates.legalMinimumWageEffectiveFrom
          ? new Date(updates.legalMinimumWageEffectiveFrom)
          : before.legalMinimumWageEffectiveFrom,
        matchingWeights:
          updates.matchingWeights === null || updates.matchingWeights === undefined
            ? (before.matchingWeights as Prisma.InputJsonValue)
            : (updates.matchingWeights as Prisma.InputJsonValue),
        adultMinimumAge: updates.adultMinimumAge ?? before.adultMinimumAge,
        financeBusinessRefundLimitPaise:
          updates.financeBusinessRefundLimitPaise ?? before.financeBusinessRefundLimitPaise,
        financeExpenseLimitPaise: updates.financeExpenseLimitPaise ?? before.financeExpenseLimitPaise,
        referralTdsYearlyLimitPaise: updates.referralTdsYearlyLimitPaise ?? before.referralTdsYearlyLimitPaise,
        payrollSalaryDays: updates.payrollSalaryDays ?? before.payrollSalaryDays,
        goLiveDate:
          updates.goLiveDate === undefined
            ? before.goLiveDate
            : updates.goLiveDate === null
              ? null
              : new Date(updates.goLiveDate),
        companyLegalName: updates.companyLegalName ?? before.companyLegalName,
        companyGstin: updates.companyGstin !== undefined ? updates.companyGstin : before.companyGstin,
        companyAddress: updates.companyAddress !== undefined ? updates.companyAddress : before.companyAddress,
        companyCin: updates.companyCin !== undefined ? updates.companyCin : before.companyCin,
        grievanceOfficerName: updates.grievanceOfficerName !== undefined ? updates.grievanceOfficerName : before.grievanceOfficerName,
        grievanceOfficerPhone: updates.grievanceOfficerPhone !== undefined ? updates.grievanceOfficerPhone : before.grievanceOfficerPhone,
        grievanceOfficerEmail: updates.grievanceOfficerEmail !== undefined ? updates.grievanceOfficerEmail : before.grievanceOfficerEmail,
        followUpGraceDays: updates.followUpGraceDays ?? before.followUpGraceDays,
        patternWindowDays: updates.patternWindowDays ?? before.patternWindowDays,
        patternBusinessMinInterviews:
          updates.patternBusinessMinInterviews ?? before.patternBusinessMinInterviews,
        patternStopDays: updates.patternStopDays ?? before.patternStopDays,
        patternAgentMinInterviews: updates.patternAgentMinInterviews ?? before.patternAgentMinInterviews,
        patternAgentRejectionPercent:
          updates.patternAgentRejectionPercent ?? before.patternAgentRejectionPercent,
        behindPaceStartDay: updates.behindPaceStartDay ?? before.behindPaceStartDay,
        behindPaceThresholdPercent: updates.behindPaceThresholdPercent ?? before.behindPaceThresholdPercent,
        registrationLinkValidHours: updates.registrationLinkValidHours ?? before.registrationLinkValidHours,
        paymentOnlyLinkMinutes: updates.paymentOnlyLinkMinutes ?? before.paymentOnlyLinkMinutes,
        signupFirstReminderMinutes: updates.signupFirstReminderMinutes === undefined ? before.signupFirstReminderMinutes : updates.signupFirstReminderMinutes,
        signupSecondReminderMinutes: updates.signupSecondReminderMinutes === undefined ? before.signupSecondReminderMinutes : updates.signupSecondReminderMinutes,
        signupBusinessCallMinutes: updates.signupBusinessCallMinutes === undefined ? before.signupBusinessCallMinutes : updates.signupBusinessCallMinutes,
        signupPaymentStopWorkingMinutes: updates.signupPaymentStopWorkingMinutes === undefined ? before.signupPaymentStopWorkingMinutes : updates.signupPaymentStopWorkingMinutes,
        signupMaxCallTries: updates.signupMaxCallTries === undefined ? before.signupMaxCallTries : updates.signupMaxCallTries,
        signupCallTryDays: updates.signupCallTryDays === undefined ? before.signupCallTryDays : updates.signupCallTryDays,
        signupReengageDays: updates.signupReengageDays === undefined ? before.signupReengageDays : updates.signupReengageDays,
        signupAreaClusterMin: updates.signupAreaClusterMin === undefined ? before.signupAreaClusterMin : updates.signupAreaClusterMin,
        signupStuckHours: updates.signupStuckHours === undefined ? before.signupStuckHours : updates.signupStuckHours,
        qualityReviewFlagHours: updates.qualityReviewFlagHours === undefined ? before.qualityReviewFlagHours : updates.qualityReviewFlagHours,
        qualityThreadOpenDays: updates.qualityThreadOpenDays === undefined ? before.qualityThreadOpenDays : updates.qualityThreadOpenDays,
        qualityTlAuditsPerAgentWeek: updates.qualityTlAuditsPerAgentWeek === undefined ? before.qualityTlAuditsPerAgentWeek : updates.qualityTlAuditsPerAgentWeek,
        qualityAuditorAuditsPerAgentWeek: updates.qualityAuditorAuditsPerAgentWeek === undefined ? before.qualityAuditorAuditsPerAgentWeek : updates.qualityAuditorAuditsPerAgentWeek,
        qualityManagerAuditsPerAgentMonth: updates.qualityManagerAuditsPerAgentMonth === undefined ? before.qualityManagerAuditsPerAgentMonth : updates.qualityManagerAuditsPerAgentMonth,
        effectiveFrom: updates.effectiveFrom ? new Date(updates.effectiveFrom) : new Date(),
        setByStaffId: actorId,
      },
    });

    const actor = await this.prisma.staff.findUnique({
      where: { id: actorId },
    });

    if (actor) {
      await this.auditService.log({
        actorId: actor.id,
        action: 'pricing_change',
        entityType: 'pricing',
        entityCode: created.id,
        before: before as unknown as Record<string, unknown>,
        after: created as unknown as Record<string, unknown>,
        city: 'Bengaluru',
      });
    }

    this.logger.log(`New pricing policy version created (${created.id}) by actor ${actorId}`);
    return created;
  }

  async updatePolicy(
    updates: Partial<PricingPolicy>,
    actorId: string,
  ): Promise<PricingPolicy> {
    return this.createVersion(updates, actorId);
  }

  /**
   * Approval limits (guide: Finance portal). Finance approves and pays a business
   * refund up to `businessRefundLimitPaise` and an expense up to `expenseLimitPaise`;
   * anything above, and any refund outside the rules, needs the CEO. Only the CEO
   * calls this (enforced on the controller); every change is a new audited version.
   */
  async updateApprovalLimits(input: {
    businessRefundLimitPaise: number;
    expenseLimitPaise: number;
  }, actorId: string): Promise<PricingPolicy> {
    const values: Array<[string, number]> = [
      ['businessRefundLimitPaise', input?.businessRefundLimitPaise],
      ['expenseLimitPaise', input?.expenseLimitPaise],
    ];
    for (const [field, value] of values) {
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new BadRequestException(`${field} must be a whole number of paise, zero or more`);
      }
    }
    return this.createVersion({
      financeBusinessRefundLimitPaise: input.businessRefundLimitPaise,
      financeExpenseLimitPaise: input.expenseLimitPaise,
    }, actorId);
  }

  async getApprovalLimits(): Promise<{ businessRefundLimitPaise: number; expenseLimitPaise: number }> {
    const policy = await this.current();
    return {
      businessRefundLimitPaise: policy.financeBusinessRefundLimitPaise,
      expenseLimitPaise: policy.financeExpenseLimitPaise,
    };
  }

  /**
   * The go-live date (owner decision 12 Nov): the CEO sets the day Laboura starts
   * using the software. Payroll counts only from the later of a person's joining
   * date and this day (days before it are handled outside the app, never absent);
   * leave accrual starts from the later of the two as well. "YYYY-MM-DD", or null
   * to clear it. Every change is a new audited Settings version. CEO only.
   */
  async updateGoLiveDate(input: { goLiveDate?: unknown }, actorId: string, now: Date = new Date()): Promise<PricingPolicy> {
    const value = input?.goLiveDate;
    let date: Date | null = null;
    if (value !== null && value !== '') {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new BadRequestException('goLiveDate must be a date like 2026-11-20, or null to clear it');
      }
      date = new Date(`${value}T00:00:00.000Z`);
      if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
        throw new BadRequestException('goLiveDate must be a real calendar date');
      }
      // A typo must not move payroll and leave years away: at most a year ahead,
      // and never before the company's first records (its first staff account or joining date).
      const latest = istDayKey(new Date(now.getTime() + GO_LIVE_MAX_DAYS_AHEAD * 24 * 3600_000));
      if (value > latest) {
        throw new BadRequestException(`goLiveDate can be at most a year ahead (${latest} at the latest)`);
      }
      const firstDay = await this.firstRecordDay();
      if (firstDay && value < firstDay) {
        throw new BadRequestException(`goLiveDate can't be before the company's first records (${firstDay})`);
      }
    }
    const before = goLiveDayOf(await this.current());
    const after = date ? date.toISOString().slice(0, 10) : null;
    if (before === after) return this.current();
    await this.assertGoLiveMonthsOpen(before, after);
    return this.createVersion({ goLiveDate: date }, actorId);
  }

  /**
   * A go-live change moves whose days count in every month from the earlier of the
   * old and new go-live month on. It is refused once any of those months has a
   * salary sheet with the CEO, approved or paid, or is closed: a frozen or closed
   * month never changes.
   */
  private async assertGoLiveMonthsOpen(before: string | null, after: string | null): Promise<void> {
    const months = [before, after].filter((d): d is string => Boolean(d)).map((d) => d.slice(0, 7)).sort();
    if (!months.length) return;
    const from = months[0];
    const frozen = await this.prisma.payrollRun.findFirst({
      where: { month: { gte: from }, status: { in: ['with_ceo', 'approved', 'paid'] } },
      orderBy: { month: 'asc' },
      select: { month: true, status: true },
    });
    if (frozen) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'go_live_payroll_frozen',
        message: `The go-live date can't change now: the ${frozen.month} salary sheet is ${frozen.status === 'with_ceo' ? 'with the CEO' : frozen.status}, and a frozen month never changes.`,
      });
    }
    const closed = await this.prisma.monthClose.findFirst({
      where: { month: { gte: from }, status: 'closed' },
      orderBy: { month: 'asc' },
      select: { month: true },
    });
    if (closed) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'month_closed',
        message: `The go-live date can't change now: ${closed.month} is closed.`,
      });
    }
  }

  /** The IST day of the company's first record: the earliest staff account or joining date. */
  private async firstRecordDay(): Promise<string | null> {
    const [created, joined] = await Promise.all([
      this.prisma.staff.findFirst({ orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
      this.prisma.staff.findFirst({ where: { joinedOn: { not: null } }, orderBy: { joinedOn: 'asc' }, select: { joinedOn: true } }),
    ]);
    const days = [created ? istDayKey(created.createdAt) : null, joined?.joinedOn ? joined.joinedOn.toISOString().slice(0, 10) : null].filter(
      (d): d is string => Boolean(d),
    );
    return days.length ? days.sort()[0] : null;
  }

  /** The go-live day as an IST calendar key ("YYYY-MM-DD"), or null when not set. */
  async goLiveDay(): Promise<string | null> {
    const policy = await this.current();
    return goLiveDayOf(policy);
  }

  /** Company legal name, GSTIN and address printed on GST invoices. CEO only. */
  async updateCompanyDetails(input: {
    legalName: string;
    gstin?: string | null;
    address?: string | null;
    cin?: string | null;
    grievanceOfficerName?: string | null;
    grievanceOfficerPhone?: string | null;
    grievanceOfficerEmail?: string | null;
  }, actorId: string): Promise<PricingPolicy> {
    const legalName = typeof input?.legalName === 'string' ? input.legalName.trim() : '';
    if (!legalName) throw new BadRequestException('legalName is required');
    const gstin = typeof input.gstin === 'string' ? input.gstin.trim().toUpperCase() : null;
    if (gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(gstin)) {
      throw new BadRequestException('gstin must be 15 characters: a 2-digit state code then 13 letters or digits');
    }
    const address = typeof input.address === 'string' ? input.address.trim() : null;
    // Legal documents (rev 176): CIN and the Grievance Officer, placeholders until registration.
    // A field left out keeps its value; an empty one clears it.
    const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) || null : null);
    const cin = input.cin === undefined ? undefined : text(input.cin, 21)?.toUpperCase() ?? null;
    if (cin && !/^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/.test(cin)) {
      throw new BadRequestException('cin must be the 21-character Corporate Identification Number');
    }
    const email = input.grievanceOfficerEmail === undefined ? undefined : text(input.grievanceOfficerEmail, 120);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new BadRequestException('grievanceOfficerEmail must be an email address');
    const phone = input.grievanceOfficerPhone === undefined ? undefined : text(input.grievanceOfficerPhone, 20);
    if (phone && !/^\+?[0-9 -]{8,20}$/.test(phone)) throw new BadRequestException('grievanceOfficerPhone must be a phone number');
    return this.createVersion({
      companyLegalName: legalName,
      companyGstin: gstin || null,
      companyAddress: address || null,
      ...(cin !== undefined ? { companyCin: cin } : {}),
      ...(input.grievanceOfficerName !== undefined ? { grievanceOfficerName: text(input.grievanceOfficerName, 120) } : {}),
      ...(phone !== undefined ? { grievanceOfficerPhone: phone } : {}),
      ...(email !== undefined ? { grievanceOfficerEmail: email } : {}),
    }, actorId);
  }

  /**
   * All twelve legal minimum wage figures (rev 193), paise a month. The four
   * unprefixed ones are Zone 1 (required, as before); Zone 2 and Zone 3 keys
   * left out keep their current figures.
   */
  async updateMinimumWages(input: UpdateMinimumWagesInput, actorId: string): Promise<PricingPolicy> {
    const before = await this.current();
    const pick = (value: unknown, current: number | null): number | null => (value === undefined || value === null ? current : (value as number));
    const values = {
      unskilledPaise: pick(input.unskilledPaise, null),
      semiSkilledPaise: pick(input.semiSkilledPaise, null),
      skilledPaise: pick(input.skilledPaise, null),
      highlySkilledPaise: pick(input.highlySkilledPaise, null),
      zone2UnskilledPaise: pick(input.zone2UnskilledPaise, before.legalMinimumWageZone2UnskilledPaise),
      zone2SemiSkilledPaise: pick(input.zone2SemiSkilledPaise, before.legalMinimumWageZone2SemiSkilledPaise),
      zone2SkilledPaise: pick(input.zone2SkilledPaise, before.legalMinimumWageZone2SkilledPaise),
      zone2HighlySkilledPaise: pick(input.zone2HighlySkilledPaise, before.legalMinimumWageZone2HighlySkilledPaise),
      zone3UnskilledPaise: pick(input.zone3UnskilledPaise, before.legalMinimumWageZone3UnskilledPaise),
      zone3SemiSkilledPaise: pick(input.zone3SemiSkilledPaise, before.legalMinimumWageZone3SemiSkilledPaise),
      zone3SkilledPaise: pick(input.zone3SkilledPaise, before.legalMinimumWageZone3SkilledPaise),
      zone3HighlySkilledPaise: pick(input.zone3HighlySkilledPaise, before.legalMinimumWageZone3HighlySkilledPaise),
    };
    for (const [field, value] of Object.entries(values)) {
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
        throw new BadRequestException(`${field} must be a positive integer number of paise`);
      }
    }
    const effectiveFrom = legalMinimumEffectiveDate(input.effectiveFrom);
    if (!effectiveFrom) throw new BadRequestException('effectiveFrom must be a valid date');
    return this.createVersion({
      legalMinimumWageUnskilledPaise: values.unskilledPaise as number,
      legalMinimumWageSemiSkilledPaise: values.semiSkilledPaise as number,
      legalMinimumWageSkilledPaise: values.skilledPaise as number,
      legalMinimumWageHighlySkilledPaise: values.highlySkilledPaise as number,
      legalMinimumWageZone2UnskilledPaise: values.zone2UnskilledPaise as number,
      legalMinimumWageZone2SemiSkilledPaise: values.zone2SemiSkilledPaise as number,
      legalMinimumWageZone2SkilledPaise: values.zone2SkilledPaise as number,
      legalMinimumWageZone2HighlySkilledPaise: values.zone2HighlySkilledPaise as number,
      legalMinimumWageZone3UnskilledPaise: values.zone3UnskilledPaise as number,
      legalMinimumWageZone3SemiSkilledPaise: values.zone3SemiSkilledPaise as number,
      legalMinimumWageZone3SkilledPaise: values.zone3SkilledPaise as number,
      legalMinimumWageZone3HighlySkilledPaise: values.zone3HighlySkilledPaise as number,
      legalMinimumWageEffectiveFrom: effectiveFrom,
    }, actorId);
  }
}

/** PUT /pricing/legal-minimum-wages. Zone 1 keys are required; Zone 2 and 3 keys are optional. */
export interface UpdateMinimumWagesInput {
  unskilledPaise: number;
  semiSkilledPaise: number;
  skilledPaise: number;
  highlySkilledPaise: number;
  zone2UnskilledPaise?: number;
  zone2SemiSkilledPaise?: number;
  zone2SkilledPaise?: number;
  zone2HighlySkilledPaise?: number;
  zone3UnskilledPaise?: number;
  zone3SemiSkilledPaise?: number;
  zone3SkilledPaise?: number;
  zone3HighlySkilledPaise?: number;
  effectiveFrom: string;
}

/**
 * The government's "in force from" date, kept as a calendar date (a DATE
 * column, stored as midnight UTC of that day). A plain "YYYY-MM-DD" is that
 * day; an instant is read as its IST day — so "start of 17 Nov IST"
 * (2026-11-16T18:30:00Z) is 17 Nov, never 16 Nov.
 */
export function legalMinimumEffectiveDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim();
  let key: string;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    key = text;
  } else {
    const instant = new Date(text);
    if (Number.isNaN(instant.getTime())) return null;
    key = new Date(instant.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
  }
  const day = new Date(`${key}T00:00:00.000Z`);
  return Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== key ? null : day;
}


import { BadRequestException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { refundGuaranteeDeadline } from '../../common/money/money';
import { PricingService } from '../pricing/pricing.service';
import { offeredFromMonthlyPaise } from '../vacancy/selected-salary-check';
import { InterviewService } from '../vacancy/interview.service';
import { TIME_CHANGE_TASK_KIND } from '../vacancy/interview-change';
import { customerMayAskTimeChange } from './customer-interview-change.service';
import { CustomerInterviewType, customerInterviewType } from './customer-interview-type';
import { businessDetailsShown } from '../vacancy/app-interview';

const DAY_MS = 24 * 60 * 60 * 1000;
/** A job seeker is paused after this many hits (guide, Hits); the Home card uses the same number. */
export const JOURNEY_HITS_MAX = 3;
/** How far back the timeline reads (newest first). */
const JOURNEY_LIMIT = 100;

export type JourneyEntryKind =
  | 'shared'
  | 'offer'
  | 'offer_declined'
  | 'offer_no_reply'
  | 'interview_booked'
  | 'interview_done'
  | 'interview_missed'
  | 'interview_cancelled'
  | 'interview_rescheduled'
  | 'joined';

export interface JourneyEntry {
  id: string;
  kind: JourneyEntryKind;
  at: Date;
  trade: string;
  area?: string | null;
  salaryMinPaise?: number | null;
  salaryMaxPaise?: number | null;
  salaryPeriod?: string | null;
  startsAt?: Date;
  /** 7 Dec 2026: in person or by phone (customer-interview-type.ts); interview entries only. */
  interviewType?: CustomerInterviewType | null;
  replyDueAt?: Date | null;
  businessName?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  result?: 'selected' | 'not_selected' | null;
  resultReason?: string | null;
  selectedSalaryPaise?: number | null;
  /** Selected below the job's own lowest offer (monthly): that offer, so he can see the difference (21 Dec 2026). */
  offeredSalaryPaise?: number | null;
  joiningDate?: Date | null;
  hit?: boolean;
  interviewId?: string;
  canReply?: boolean;
  needsNewTime?: boolean;
  canAskTimeChange?: boolean;
  timeChangeRequested?: boolean;
  cancelReason?: string | null;
  newStartsAt?: Date | null;
}

/** S10 (rev 176): the legacy offer_rejected is offer_declined everywhere. */
function hitReason(reason: string): 'no_pickup' | 'offer_declined' | 'offer_no_reply' | 'interview_no_show' {
  if (reason === 'offer_rejected') return 'offer_declined';
  return reason as 'no_pickup' | 'offer_declined' | 'offer_no_reply' | 'interview_no_show';
}

function tradeOf(vacancy: { roleTitle: string | null; tradeSkill: string }): string {
  return vacancy.roleTitle?.trim() || vacancy.tradeSkill;
}

/**
 * Customer app v3 (owner, 6 Dec 2026): "My jobs" — everything Laboura did for a job seeker, newest
 * first: his profile shared with a business, every offer and how it ended, every interview and its
 * result, the hits, the job he joined. Read-only over the existing records (CandidateIntroduction,
 * Interview, JobSeekerHit, Placement).
 *
 * No-bypass (guide): a business name, address or pin only for an interview that was booked (its
 * details were sent, `businessDetailsSentAt`), never for a profile shared, an offer, a declined offer
 * or one he did not answer. Nothing about other candidates.
 */
@Injectable()
export class CustomerJourneyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly scope: CustomerScopeService,
    private readonly pricing: PricingService,
    private readonly interviews: InterviewService,
    private readonly audit: AuditService,
  ) {}

  /** GET /me/profiles/:profileId/journey */
  async journey(accountId: string, profileId: string) {
    const profile = await this.scope.profile(accountId, profileId, 'job_seeker');
    return this.journeyFor(profile.jobSeekerId!);
  }

  async journeyFor(jobSeekerId: string) {
    const now = this.clock.now();
    const [seeker, policy, introductions, interviews, hits, placements] = await Promise.all([
      this.prisma.jobSeeker.findUniqueOrThrow({ where: { id: jobSeekerId }, select: { hitCount: true, guaranteeStartsAt: true } }),
      this.pricing.current(),
      this.prisma.candidateIntroduction.findMany({
        where: { jobSeekerId },
        orderBy: { shownAt: 'desc' },
        take: JOURNEY_LIMIT,
        select: {
          id: true,
          shownAt: true,
          vacancy: { select: { tradeSkill: true, roleTitle: true, locality: true } },
          business: { select: { locality: true } },
        },
      }),
      this.prisma.interview.findMany({
        where: { jobSeekerId },
        orderBy: { offerSentAt: 'desc' },
        take: JOURNEY_LIMIT,
        select: {
          id: true,
          status: true,
          slotStartsAt: true,
          slotEndsAt: true,
          offerSentAt: true,
          replyDueAt: true,
          candidateRespondedAt: true,
          businessDetailsSentAt: true,
          suitabilitySnapshot: true,
          needsNewTimeAt: true,
          resultRecordedAt: true,
          result: true,
          resultReason: true,
          selectedSalaryPaise: true,
          selectedJoiningDate: true,
          cancelReason: true,
          cancelledAt: true,
          rescheduledAt: true,
          updatedAt: true,
          interviewType: true,
          rescheduledTo: { select: { slotStartsAt: true } },
          vacancy: { select: { tradeSkill: true, roleTitle: true, locality: true, salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true, interviewType: true, branch: { select: { address: true, latitude: true, longitude: true } } } },
          business: { select: { name: true, address: true, locality: true, latitude: true, longitude: true } },
        },
      }),
      this.prisma.jobSeekerHit.findMany({
        where: { jobSeekerId },
        orderBy: { recordedAt: 'desc' },
        take: JOURNEY_LIMIT,
        select: { id: true, reason: true, recordedAt: true, interviewId: true, reversedAt: true, supersededAt: true },
      }),
      this.prisma.placement.findMany({
        where: { jobSeekerId, joinedDate: { not: null } },
        orderBy: { joinedDate: 'desc' },
        take: JOURNEY_LIMIT,
        select: {
          id: true,
          joinedDate: true,
          agreedSalary: true,
          vacancy: { select: { tradeSkill: true, roleTitle: true } },
          business: { select: { name: true, address: true, locality: true } },
        },
      }),
    ]);

    const liveHitByInterview = new Map<string, boolean>();
    for (const hit of hits) {
      if (hit.interviewId && !hit.reversedAt && !hit.supersededAt) liveHitByInterview.set(hit.interviewId, true);
    }
    const timeChangeAsked = new Set(
      (interviews.length
        ? await this.prisma.followUpTask.findMany({
            where: { kind: TIME_CHANGE_TASK_KIND, relatedType: 'interview', relatedId: { in: interviews.map((iv) => iv.id) }, subjectType: 'job_seeker', status: 'pending' },
            select: { relatedId: true },
          })
        : []
      ).map((t) => t.relatedId),
    );

    const entries: JourneyEntry[] = [];
    for (const intro of introductions) {
      entries.push({
        id: `shared:${intro.id}`,
        kind: 'shared',
        at: intro.shownAt,
        trade: tradeOf(intro.vacancy),
        area: intro.vacancy.locality ?? intro.business.locality ?? null,
      });
    }
    for (const iv of interviews) {
      const booked = businessDetailsShown(iv);
      const base = {
        id: `interview:${iv.id}`,
        interviewId: iv.id,
        trade: tradeOf(iv.vacancy),
        area: iv.vacancy.locality ?? iv.business.locality ?? null,
        salaryMinPaise: iv.vacancy.salaryMinPaise,
        salaryMaxPaise: iv.vacancy.salaryMaxPaise ?? iv.vacancy.salaryMinPaise,
        salaryPeriod: iv.vacancy.salaryPeriod ?? 'monthly',
        startsAt: iv.slotStartsAt,
        interviewType: customerInterviewType(iv.interviewType, iv.vacancy.interviewType),
        // No-bypass: the business only once the interview was booked and its details sent.
        businessName: booked ? iv.business.name : null,
        // The branch he has to go to, when the vacancy is at a branch.
        address: booked ? (iv.vacancy.branch?.address ?? iv.business.address) : null,
        latitude: booked ? (iv.vacancy.branch?.latitude ?? iv.business.latitude) : null,
        longitude: booked ? (iv.vacancy.branch?.longitude ?? iv.business.longitude) : null,
      };
      const hit = liveHitByInterview.get(iv.id) ?? false;
      const askable = customerMayAskTimeChange(iv, now) && !iv.needsNewTimeAt;
      switch (iv.status) {
        case 'offered':
          entries.push({
            ...base,
            kind: 'offer',
            at: iv.offerSentAt,
            replyDueAt: iv.needsNewTimeAt ? null : iv.replyDueAt,
            canReply: !iv.candidateRespondedAt && !iv.needsNewTimeAt && now.getTime() <= iv.replyDueAt.getTime(),
            needsNewTime: Boolean(iv.needsNewTimeAt),
            canAskTimeChange: askable,
            timeChangeRequested: timeChangeAsked.has(iv.id),
          });
          break;
        case 'confirmed':
          entries.push({
            ...base,
            kind: 'interview_booked',
            at: iv.candidateRespondedAt ?? iv.offerSentAt,
            canAskTimeChange: askable,
            timeChangeRequested: timeChangeAsked.has(iv.id),
          });
          break;
        case 'declined':
          entries.push({ ...base, kind: 'offer_declined', at: iv.candidateRespondedAt ?? iv.updatedAt, hit });
          break;
        case 'no_reply':
          entries.push({ ...base, kind: 'offer_no_reply', at: iv.replyDueAt, hit });
          break;
        case 'no_show':
          entries.push({ ...base, kind: 'interview_missed', at: iv.slotStartsAt, hit });
          break;
        case 'cancelled':
          entries.push({ ...base, kind: 'interview_cancelled', at: iv.cancelledAt ?? iv.updatedAt, cancelReason: iv.cancelReason });
          break;
        case 'rescheduled':
          entries.push({ ...base, kind: 'interview_rescheduled', at: iv.rescheduledAt ?? iv.updatedAt, newStartsAt: iv.rescheduledTo?.slotStartsAt ?? null });
          break;
        default: {
          // completed, no_result: the interview happened (or its time passed); the owner's result when given.
          const result = iv.result === 'selected' || iv.result === 'not_selected' ? iv.result : null;
          entries.push({
            ...base,
            kind: 'interview_done',
            at: iv.resultRecordedAt ?? iv.slotEndsAt,
            result,
            resultReason: result === 'not_selected' ? iv.resultReason : null,
            selectedSalaryPaise: result === 'selected' ? iv.selectedSalaryPaise : null,
            joiningDate: result === 'selected' ? iv.selectedJoiningDate : null,
            // 21 Dec 2026: selected at less than the job offered: he sees what the job offered; our team checks it.
            offeredSalaryPaise: result === 'selected' ? salaryBelowOffer(iv.selectedSalaryPaise, iv.vacancy, policy.salaryDaysPerMonth) : null,
          });
        }
      }
    }
    for (const placement of placements) {
      entries.push({
        id: `joined:${placement.id}`,
        kind: 'joined',
        at: placement.joinedDate!,
        trade: tradeOf(placement.vacancy),
        businessName: placement.business.name,
        address: placement.business.address,
        area: placement.business.locality ?? null,
        selectedSalaryPaise: placement.agreedSalary,
        joiningDate: placement.joinedDate,
      });
    }
    entries.sort((a, b) => b.at.getTime() - a.at.getTime());

    const startsAt = seeker.guaranteeStartsAt;
    const days = policy.jobSeekerGuaranteeDays;
    const guarantee = startsAt
      ? {
          day: Math.max(1, Math.min(days, Math.floor((now.getTime() - startsAt.getTime()) / DAY_MS) + 1)),
          of: days,
          startsAt,
          endsAt: refundGuaranteeDeadline(startsAt, days),
        }
      : null;

    return {
      guarantee,
      counts: {
        shared: introductions.length,
        offers: interviews.filter((iv) => iv.status !== 'rescheduled').length,
        interviews: interviews.filter((iv) => ['confirmed', 'completed', 'no_show', 'no_result'].includes(iv.status)).length,
        hits: seeker.hitCount,
        hitsMax: JOURNEY_HITS_MAX,
      },
      entries,
      hits: hits.map((h) => ({
        id: h.id,
        reason: hitReason(h.reason),
        at: h.recordedAt,
        interviewId: h.interviewId,
        reversed: Boolean(h.reversedAt || h.supersededAt),
      })),
    };
  }

  /**
   * POST /me/profiles/:profileId/interviews/:interviewId/reply — his answer to an offer inside the
   * app, by the same rules as the offer link (P03). "No" is a hit (unless the offer is below his
   * guaranteed floor), so it needs `confirmHit: true`: without it, 409 CONFIRM_HIT and nothing saved.
   */
  async reply(accountId: string, profileId: string, interviewId: string, body: Record<string, unknown>) {
    const profile = await this.scope.profile(accountId, profileId, 'job_seeker');
    const jobSeekerId = profile.jobSeekerId!;
    const answer = body?.answer;
    if (answer !== 'yes' && answer !== 'no') {
      throw new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, 'answer must be yes or no', { field: 'answer' });
    }
    const reason = typeof body?.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 200) : null;
    if (reason && /\d{9,}/.test(reason.replace(/[\s-]/g, ''))) {
      throw new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, 'Do not write ID or phone numbers here', { field: 'reason' });
    }
    // Only his own interview: another person's id answers exactly like one that does not exist.
    const interview = await this.prisma.interview.findFirst({ where: { id: interviewId, jobSeekerId }, select: { id: true, code: true, status: true } });
    if (!interview) throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'Interview not found');
    if (answer === 'no' && body?.confirmHit !== true && (await this.interviews.declineWouldBeHit(interview.id))) {
      const seeker = await this.prisma.jobSeeker.findUniqueOrThrow({ where: { id: jobSeekerId }, select: { hitCount: true } });
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.CONFIRM_HIT, 'Saying no to this offer counts as 1 hit. 3 hits pause your profile.', {
        hitsNow: seeker.hitCount,
        hitsMax: JOURNEY_HITS_MAX,
      });
    }
    let outcome: { status: string; timePassed?: boolean };
    try {
      outcome = await this.interviews.respondFromApp(interview.id, answer === 'yes', reason);
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof NotFoundException) {
        throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, error.message);
      }
      throw error;
    }
    await this.audit.log({
      actorId: `customer:${accountId}`,
      action: 'customer.offer_replied',
      entityType: 'Interview',
      entityCode: interview.code,
      before: { status: interview.status },
      after: { status: outcome.status, answer, timePassed: outcome.timePassed === true },
      changedFields: ['status'],
      reason: 'The job seeker answered the offer in the Laboura app',
    });
    return this.journeyFor(jobSeekerId);
  }
}

/** The job's lowest offered monthly salary when the salary recorded at "Selected" is below it, else null. */
function salaryBelowOffer(selectedSalaryPaise: number | null, vacancy: { salaryMinPaise: number | null; salaryPeriod: string | null }, salaryDaysPerMonth: number): number | null {
  if (!selectedSalaryPaise) return null;
  const offered = offeredFromMonthlyPaise(vacancy, salaryDaysPerMonth);
  return offered !== null && selectedSalaryPaise < offered ? offered : null;
}

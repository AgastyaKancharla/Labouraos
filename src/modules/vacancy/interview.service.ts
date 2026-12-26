import { renderTemplate } from '../message/whatsapp-templates';
import { SEEKER_NOT_BANNED } from '../../common/banned/not-banned';
import { PRODUCT_LANGUAGE } from '../../common/language/english-only';
import { candidatePhotoLink, isValidCandidatePhotoToken } from './candidate-photo-link';
import { OwnTeam } from '../../common/rbac/own-team';
import { managerRecordWheres } from '../../common/rbac/manager-scope';
import { queryText } from '../../common/http/plain-query';
import { LegalDocumentService } from '../legal/legal-document.service';
import { ReconsentRequiredException, staffReconsentMessage } from '../legal/legal-status';
import {
  BadRequestException,
  ForbiddenException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  Inject,
  Logger,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { codedError } from '../../common/http/coded-error';
import { isUnconfirmedVacancyStatus, isVacancyWaitingForTeamLead, VACANCY_WAITS_FOR_TEAM_LEAD_MESSAGE } from './vacancy-confirmation.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';
import { AuditService } from '../../common/audit/audit.service';
import { PricingService } from '../pricing/pricing.service';
import { ConsentClock } from '../consent/consent-clock';
import { ConsentLinkService } from '../consent/consent-link.service';
import { MessagingService } from '../message/messaging.service';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { localCalendarToUtc } from '../../common/time/period-boundary';
import { resultChaseFrom } from './interview-result-chase';
import { formatINR } from '../../common/money/money';
import { MatchingService } from './matching.service';
import { publicPageLink } from '../../common/public-pages';
import { JobSeekerService } from '../job-seeker/job-seeker.service';
import { CallService } from '../call/call.service';
import { CANDIDATE_PHOTO_LINK_TTL_SECONDS, CANDIDATE_PHOTO_STORAGE, CandidatePhotoStorage } from '../job-seeker/photo-storage';
import { BusinessVerificationService } from '../business/business-verification.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { PlacementService } from '../placement/placement.service';
import { BUSINESS_SUSPENDED_MESSAGE, NOT_FIELD_CHECKED_WARNING, businessAccessMessage, businessCandidateAccess, isBusinessSuspended } from '../business/business-candidate-access';
import { resolveFollowUpAgent } from './interview-follow-up-agent';
import { sameIndianMobile } from '../../common/phone/indian-mobile';
import { CustomerNotificationHooks } from '../customer-notification/customer-notification-hooks.service';
import { agentForJobSeeker, INTERVIEW_NOT_HAPPENING } from './interview-change';
import { closeTimeChangeTasks, openTimeChangeTask } from './interview-change-task';
import { joiningDateText } from '../placement/joining-text';
import { INTERVIEW_RESULT_CHASE_KIND } from '../follow-up/follow-up.constants';
import { PayGateService } from '../pay-gates/pay-gate.service';
import { RESULT_RECORDED_ACTION, RESULT_SOURCE_OWNER_APP, RESULT_SOURCE_OWNER_LINK, ResultSource } from './interview-result-source';
import { SELECTED_BELOW_MINIMUM_CODE, SELECTED_SALARY_BELOW_OFFER_FLAG, SelectedSalaryCheck, selectedSalaryCheck } from './selected-salary-check';
import { tradeNameKey } from '../trade/trade.service';
import { formatClock12IST, formatDateTime12IST } from '../../common/time/clock12';
import { APP_INTERVIEW_SOURCE } from './app-interview';

/** The fixed reasons an owner picks for "not selected" (P05). */
/** The two messages that carry a confirmed interview's details (the candidate's and the owner's). */
const CONFIRMATION_TEMPLATES = ['interview_booked', 'interview_candidate_for_owner'] as const;
/** What the offer page shows in place of the shop's name while the details are held until the job seeker pays (switch pay_before_interview). */
export const DETAILS_HELD_PAGE_TEXT = 'Shown after you pay the Rs 400 balance';
/** How many failed sends of those messages a confirmed interview gets before the sweep stops trying (5 Dec 2026). */
export const CONFIRMATION_DETAILS_MAX_TRIES = 10;

export const NOT_SELECTED_REASONS = ['skills', 'experience', 'communication', 'salary_expectation', 'not_suitable', 'other'] as const;

function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name.trim();
}

/**
 * The owner result as the public page returns it: the placement and its
 * payment, without the nested candidate, business and vacancy records — the
 * candidate's number and details reach the business only after it pays.
 */
export function publicOwnerResult<T extends { placement: unknown }>(result: T) {
  const placement = result.placement as (Record<string, unknown> & { jobSeeker?: { name?: string } }) | null;
  if (!placement) return { ...result, placement: null };
  const { jobSeeker, business: _business, vacancy: _vacancy, payments: _payments, ...rest } = placement;
  void _business; void _vacancy; void _payments;
  return {
    ...result,
    placement: { ...rest, candidateFirstName: jobSeeker?.name ? firstNameOf(jobSeeker.name) : null },
  };
}

interface BookInterviewDto {
  vacancyId: string;
  jobSeekerId: string;
  /** One of the vacancy's slots, or — for a walk-in vacancy with no slot — walkInDate. */
  slotId?: string;
  /** 1 Dec: YYYY-MM-DD; the walk-in day for a vacancy with no slot (see walkInSlotFor). */
  walkInDate?: string;
  /**
   * 25 Nov (rev 212, B9f): how the interview happens — at_shop / walk_in (at the workplace),
   * phone, or laboura_office. At a workplace inside the owner's home the first interview must be
   * phone or laboura_office. Absent means at the workplace (as before).
   */
  interviewType?: string;
  /**
   * 21 Dec 2026 (owner, decision 7): a Team Lead, Manager or the CEO books for one of their agents. That agent is the one who
   * follows up (proposedByStaffId: credit, follow-up calls, reminders); the audit row names the senior who typed it.
   */
  onBehalfOfStaffId?: string;
  /** 21 Dec 2026 (owner, decision 8): the person booking ticked "I know this shop is not field-checked yet". */
  acknowledgeNotFieldChecked?: boolean;
}

/** Interview types that do not take the candidate to the workplace. */
export const AWAY_FROM_WORKPLACE_INTERVIEW_TYPES = ['phone', 'laboura_office'];
export const HOME_WORKPLACE_FIRST_INTERVIEW_MESSAGE =
  "This workplace is the owner's home: the first interview is by phone or at the Laboura office";

/** B9f: a home workplace's first interview never takes the candidate to the home (pure, for tests). */
export function homeWorkplaceInterviewAllowed(runsFromHome: boolean, earlierInterviews: number, interviewType: string | null | undefined): boolean {
  if (!runsFromHome || earlierInterviews > 0) return true;
  return AWAY_FROM_WORKPLACE_INTERVIEW_TYPES.includes(interviewType ?? '');
}

/** The variables of the offer message (interview_offer) and of "the time changed" (interview_time_changed). */
export function interviewOfferVariables(
  vacancy: {
    roleTitle: string | null; tradeSkill: string; locality: string | null; shift: string | null;
    salaryMinPaise: number | null; salaryMaxPaise: number | null;
    business: { locality: string | null; runsFromHome: boolean };
  },
  interviewType: string | null | undefined,
  startsAt: Date,
  link: string,
) {
  const interviewDay = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' }).format(startsAt);
  const interviewTime = formatClock12IST(startsAt);
  const salaryMin = vacancy.salaryMinPaise;
  if (salaryMin === null) throw new BadRequestException('The vacancy must have a salary range before an offer is sent');
  const salaryMax = vacancy.salaryMaxPaise ?? salaryMin;
  return {
    jobType: vacancy.roleTitle?.trim() || vacancy.tradeSkill,
    // B9f: the candidate is told before the interview that the workplace is a home.
    area: `${vacancy.locality || vacancy.business.locality || ''}${vacancy.business.runsFromHome ? " (the workplace is the owner's home)" : ''}${interviewType === 'laboura_office' ? ', interview at the Laboura office' : interviewType === 'phone' ? ', interview by phone' : ''}`,
    // Item 40 (3 Dec 2026): one figure when the vacancy has one salary, not "₹15,000–₹15,000".
    salaryRange: salaryMax === salaryMin ? formatINR(salaryMin) : `${formatINR(salaryMin)}–${formatINR(salaryMax)}`,
    shift: vacancy.shift ?? '',
    interviewDay,
    interviewTime,
    link,
  };
}

interface MatchForBooking {
  jobSeekerId: string;
  score: number;
  matchReasons: string[];
  card: {
    trade: string;
    distanceKm: number;
    expectedSalary: { minPaise: number; maxPaise: number };
    matchReasons: string[];
  };
}

/** 4 Dec 2026: "Resend the result link to the owner" — at most once in this many minutes per interview. */
export const RESULT_LINK_RESEND_MINUTES = 30;
export const RESULT_LINK_RESENT_ACTION = 'interview.result_link_resent';

/**
 * 4 Dec 2026 (live test): the reminders that ask someone to get an interview's result. Once a result
 * is recorded — by the owner's link, the owner's app, the field agent in the shop with the owner's
 * code, or the field agent's "Didn't come" — they are answered and close as resolved by the system.
 */
export const RESULT_REMINDER_FLAG_KINDS = ['interview_result_due', 'interview_result_overdue'] as const;
/** Interview statuses a recorded owner result leaves (Selected / Not selected → completed, Did not come → no_show). */
const EARLY_RESULT_STATUSES = ['completed', 'no_show'] as const;

const RESULT_LABELS: Record<string, string> = {
  selected: 'selected', not_selected: 'not selected', candidate_no_show: 'did not come',
};

/**
 * 4 Dec 2026 (live test): the booked page read "JP Nagar, 560078, JP Nagar" — the business address
 * already names the area. The page shows the area only when the address does not already say it.
 */
export function addressWithoutArea(address: string | null | undefined, area: string | null | undefined): { address: string; area: string } {
  const a = (address ?? '').trim();
  const ar = (area ?? '').trim();
  return { address: a, area: ar && a.toLowerCase().includes(ar.toLowerCase()) ? '' : ar };
}

/**
 * The same for the approved `interview_booked` message, whose text always prints both
 * ("{{address}}, {{area}}"): a part of the address that is just the area is left out of the
 * address instead (an address that is only the area keeps it, and the area stays).
 */
export function messageAddressAndArea(address: string | null | undefined, area: string | null | undefined): { address: string; area: string } {
  const a = (address ?? '').trim();
  const ar = (area ?? '').trim();
  if (!a || !ar) return { address: a, area: ar };
  const parts = a.split(',').map((x) => x.trim()).filter(Boolean);
  const rest = parts.filter((x) => x.toLowerCase() !== ar.toLowerCase());
  return rest.length && rest.length < parts.length ? { address: rest.join(', '), area: ar } : { address: a, area: ar };
}

/** 1 Dec: how far ahead a walk-in day can be picked when the vacancy has no slot. */
const WALK_IN_DAYS_AHEAD = 14;

@Injectable()
export class InterviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idService: IdService,
    private readonly auditService: AuditService,
    private readonly pricingService: PricingService,
    private readonly clock: ConsentClock,
    private readonly consentLinks: ConsentLinkService,
    private readonly messagingService: MessagingService,
    private readonly matchingService: MatchingService,
    private readonly jobSeekerService: JobSeekerService,
    private readonly calls: CallService,
    private readonly businessVerification: BusinessVerificationService,
    private readonly reviewFlags: ReviewFlagService,
    private readonly placements: PlacementService,
    @Optional() @Inject(CANDIDATE_PHOTO_STORAGE) private readonly photoStorage?: CandidatePhotoStorage,
    @Optional() private readonly customerNotifications?: CustomerNotificationHooks,
    // Required (no @Optional): the re-consent guard never fails open.
    private readonly legal?: LegalDocumentService,
    // 22 Dec 2026: the pay gates (switch pay_before_interview). Absent in older specs: then nothing is gated.
    @Optional() private readonly payGates?: PayGateService,
  ) {}

  /** Review H3: no booking or accepted offer while he must accept the updated terms (RECONSENT_REQUIRED). */
  private async assertTermsCurrent(jobSeekerId: string, forStaff = false) {
    if (!this.legal) throw new Error('LegalDocumentService is required for the re-consent guard');
    const status = await this.legal.status('job_seeker', jobSeekerId);
    if (status.needsReconsent) throw new ReconsentRequiredException(status, forStaff ? staffReconsentMessage(status) : undefined);
  }

  /**
   * 1 Dec: a walk-in vacancy with no open slot (a vacancy added in Laboura Field has none) —
   * the slot for the picked day at the usual walk-in hours from Settings (Master Guide: walk-in
   * 10:30 AM–6:00 PM by default), made once per day, so the call agent can book it like the field
   * agent does. Tomorrow at the earliest when today's walk-in has started; at most 14 days ahead.
   */
  async walkInSlotFor(vacancyRef: string, walkInDate: string): Promise<string> {
    const vacancy = await this.prisma.vacancy.findFirst({
      where: vacancyRef?.startsWith('VC-') ? { code: vacancyRef } : { id: vacancyRef ?? '' },
      select: { id: true, interviewType: true },
    });
    if (!vacancy) throw new NotFoundException(`Vacancy '${vacancyRef}' not found`);
    if ((vacancy.interviewType ?? 'walk_in') !== 'walk_in') throw new BadRequestException('Pick one of the interview slots for this job');
    const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(walkInDate ?? '');
    if (!day) throw new BadRequestException('Pick the walk-in day');
    const policy = await this.pricingService.current();
    const at = (clock: string) => {
      const [h, m] = clock.split(':').map(Number);
      return localCalendarToUtc(Number(day[1]), Number(day[2]), Number(day[3]), h, m, 0, 0, 'Asia/Kolkata');
    };
    const startsAt = at(policy.walkInStart);
    const endsAt = at(policy.walkInEnd);
    const now = this.clock.now();
    if (startsAt.getTime() <= now.getTime()) throw new BadRequestException('Pick a walk-in day in the future');
    if (startsAt.getTime() > now.getTime() + WALK_IN_DAYS_AHEAD * 24 * 60 * 60 * 1000) throw new BadRequestException(`Pick a walk-in day within ${WALK_IN_DAYS_AHEAD} days`);
    // One slot per vacancy and day, even when two bookings for it arrive together: the get-or-create
    // runs under a lock for this vacancy and day.
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`walk-in-slot:${vacancy.id}:${walkInDate}`}))`);
      const existing = await tx.vacancyInterviewSlot.findFirst({ where: { vacancyId: vacancy.id, startsAt, endsAt }, select: { id: true } });
      if (existing) return existing.id;
      const slot = await tx.vacancyInterviewSlot.create({ data: { vacancyId: vacancy.id, startsAt, endsAt, capacity: null } });
      return slot.id;
    });
  }

  async book(dto: BookInterviewDto, staffId: string) {
    if (!dto?.vacancyId || !dto?.jobSeekerId || (!dto?.slotId && !dto?.walkInDate)) {
      throw new BadRequestException('vacancyId, jobSeekerId and slotId are required');
    }

    const actor = await this.prisma.staff.findUnique({ where: { id: staffId } });
    if (!actor) throw new NotFoundException('Staff not found');
    if (!['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'].includes(actor.role)) {
      throw new ForbiddenException('This staff role cannot book interviews');
    }

    const vacancy = await this.prisma.vacancy.findFirst({
      where: dto.vacancyId.startsWith('VC-') ? { code: dto.vacancyId } : { id: dto.vacancyId },
      include: { business: true },
    });
    if (!vacancy) throw new NotFoundException(`Vacancy '${dto.vacancyId}' not found`);
    if (isUnconfirmedVacancyStatus(vacancy.status)) {
      throw new BadRequestException('An interview can only be booked once the contact person confirms the vacancy');
    }
    if (isVacancyWaitingForTeamLead(vacancy.status)) throw new BadRequestException(VACANCY_WAITS_FOR_TEAM_LEAD_MESSAGE);
    // Owner, 21 Dec 2026 (decision 8): a shop that paid but is not field-checked can be booked, with a warning and a tick.
    const businessAccess = businessCandidateAccess(vacancy.business, undefined, { allowPaidNotFieldChecked: true });
    if (!businessAccess.allowed) {
      throw new BadRequestException(businessAccessMessage(businessAccess, 'The business must be verified before an interview can be booked'));
    }
    const notFieldChecked = businessAccess.basis === 'paid_not_field_checked';
    if (notFieldChecked && dto.acknowledgeNotFieldChecked !== true) {
      throw codedError(HttpStatus.BAD_REQUEST, 'NOT_FIELD_CHECKED_CONFIRM_REQUIRED', NOT_FIELD_CHECKED_WARNING);
    }
    // The agent who follows up: the one a senior picked (in scope, checked here), else the person booking.
    const followUp = await resolveFollowUpAgent(this.prisma, actor, dto.onBehalfOfStaffId);
    const proposer = followUp ?? actor;
    if (actor.role === 'field_agent' && vacancy.business.accountAgentId !== actor.id) {
      throw new ForbiddenException('Field agents may only book interviews for their account businesses');
    }
    if (followUp?.role === 'field_agent' && vacancy.business.accountAgentId !== followUp.id) {
      throw new BadRequestException('A field agent can follow up only the businesses he is the account agent of');
    }
    if (vacancy.business.runsFromHome) {
      const earlier = await this.prisma.interview.count({
        where: { businessId: vacancy.businessId, status: { notIn: [...INTERVIEW_NOT_HAPPENING] } },
      });
      if (!homeWorkplaceInterviewAllowed(true, earlier, dto.interviewType)) {
        throw codedError(HttpStatus.BAD_REQUEST, 'HOME_WORKPLACE_FIRST_INTERVIEW', HOME_WORKPLACE_FIRST_INTERVIEW_MESSAGE);
      }
    }
    if (actor.role === 'team_lead') {
      const belongsToTeam = await new OwnTeam(this.prisma).ownsBusiness(actor.id, vacancy.business);
      if (!belongsToTeam) throw new ForbiddenException('This business is outside your team');
    }

    const seeker = await this.prisma.jobSeeker.findFirst({
      where: dto.jobSeekerId.startsWith('JS-')
        ? { code: dto.jobSeekerId }
        : { id: dto.jobSeekerId },
    });
    if (!seeker) throw new NotFoundException(`Job seeker '${dto.jobSeekerId}' not found`);
    await this.assertTermsCurrent(seeker.id, true);
    // 22 Dec 2026 (switch pay_before_interview): only a job seeker who paid at least the Rs 99 can be booked. Off: nothing here.
    await this.payGates?.assertBookable([seeker.id]);

    // 1 Dec: a walk-in day is turned into its slot only after every check above and the matching
    // rules pass, so a refused booking never leaves a slot behind.
    let walkInMatch: Awaited<ReturnType<InterviewService['findMatchingCandidate']>> | null = null;
    let slotId = dto.slotId;
    if (!slotId) {
      walkInMatch = await this.findMatchingCandidate(vacancy.id, seeker.id);
      if (!walkInMatch) throw new BadRequestException('The job seeker does not pass current matching rules for this vacancy');
      slotId = await this.walkInSlotFor(vacancy.id, dto.walkInDate as string);
    }
    const slot = await this.prisma.vacancyInterviewSlot.findUnique({ where: { id: slotId } });
    if (!slot || slot.vacancyId !== vacancy.id) {
      throw new BadRequestException('The interview slot must belong to the selected vacancy');
    }
    const policy = await this.pricingService.current();
    const now = this.clock.now();
    if (slot.startsAt.getTime() <= now.getTime()) {
      throw new BadRequestException('The interview slot must be in the future');
    }
    if (slot.endsAt.getTime() <= slot.startsAt.getTime()) {
      throw new BadRequestException('The interview slot must end after it starts');
    }

    const match = walkInMatch ?? await this.findMatchingCandidate(vacancy.id, seeker.id);
    if (!match) {
      throw new BadRequestException('The job seeker does not pass current matching rules for this vacancy');
    }

    const replyDueAt = new Date(now.getTime() + policy.offerReplyHours * 60 * 60 * 1000);
    // 12 Dec 2026: chase from the next morning (no 8 PM same-day rule), see interview-result-chase.ts.
    const resultDueAt = resultChaseFrom(slot.endsAt);
    const agentAttendanceRequired = await this.requiresAttendance(vacancy.business);

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "VacancyInterviewSlot" WHERE "id" = ${slot.id} FOR UPDATE
      `);
      const currentSlot = await tx.vacancyInterviewSlot.findUnique({ where: { id: slot.id } });
      if (!currentSlot || currentSlot.vacancyId !== vacancy.id) {
        throw new BadRequestException('The interview slot is no longer available for this vacancy');
      }
      if (currentSlot.startsAt.getTime() <= now.getTime()) {
        throw new BadRequestException('The interview slot must be in the future');
      }
      const existingOffer = await tx.interview.findFirst({
        where: {
          vacancyInterviewSlotId: slot.id,
          jobSeekerId: seeker.id,
          status: { in: ['offered', 'confirmed'] },
        },
      });
      if (existingOffer) return { interview: existingOffer, created: false };

      const occupied = await tx.interview.count({
        where: { vacancyInterviewSlotId: slot.id, status: { in: ['offered', 'confirmed'] } },
      });
      if (currentSlot.capacity !== null && occupied >= currentSlot.capacity) {
        throw new BadRequestException('The interview slot has no remaining capacity');
      }

      const code = await this.idService.generateCode('interview');
      const interview = await tx.interview.create({
        data: {
          code,
          vacancyId: vacancy.id,
          businessId: vacancy.businessId,
          jobSeekerId: seeker.id,
          vacancyInterviewSlotId: currentSlot.id,
          slotStartsAt: currentSlot.startsAt,
          slotEndsAt: currentSlot.endsAt,
          proposedByStaffId: proposer.id,
          proposedAt: now,
          suitabilitySnapshot: {
            trade: { vacancy: vacancy.tradeSkill, matched: match.card.trade },
            salary: {
              vacancyMinPaise: vacancy.salaryMinPaise,
              vacancyMaxPaise: vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise,
              vacancyPeriod: vacancy.salaryPeriod,
              candidateMinPaise: match.card.expectedSalary.minPaise,
              candidateMaxPaise: match.card.expectedSalary.maxPaise,
              passed: true,
            },
            distance: {
              distanceKm: match.card.distanceKm,
              travelDistanceKm: seeker.travelDistanceKm,
              passed: true,
            },
            shift: { candidate: seeker.shiftPreference, vacancy: vacancy.shift, passed: true },
            slot: {
              id: currentSlot.id,
              startsAt: currentSlot.startsAt.toISOString(),
              endsAt: currentSlot.endsAt.toISOString(),
              passed: true,
            },
          },
          status: 'offered',
          offerSentAt: now,
          replyDueAt,
          resultDueAt,
          agentAttendanceRequired,
          interviewType: dto.interviewType && ['at_shop', 'walk_in', 'phone', 'laboura_office'].includes(dto.interviewType) ? dto.interviewType : null,
        },
      });
      await recordStatusChange(tx, {
        subjectType: 'interview',
        subjectId: interview.id,
        fromStatus: null,
        toStatus: 'offered',
        changedByStaffId: actor.id,
        changedAt: now,
      });
      if (vacancy.replacementForPlacementId) {
        await tx.replacementCandidate.create({
          data: {
            placementId: vacancy.replacementForPlacementId,
            jobSeekerId: seeker.id,
            interviewId: interview.id,
            status: 'offered',
            offeredAt: now,
          },
        });
      }
      return { interview, created: true };
    });

    if (!created.created) {
      return created.interview;
    }

    const replyToken = await this.consentLinks.createInterviewActionToken(
      created.interview.id,
      'candidate_reply',
      seeker.phone,
      replyDueAt,
    );
    const link = publicPageLink('offerReply', replyToken);
    const variables = interviewOfferVariables(vacancy, dto.interviewType, slot.startsAt, link);

    // An offer is sent on WhatsApp and by SMS (owner, 3 Dec 2026: WhatsApp is enough while SMS is not
    // set up). It stands when at least one of them went; only when neither went is it cancelled.
    const both = await this.messagingService.sendBoth({
      template: 'interview_offer',
      subjectType: 'job_seeker',
      subjectId: seeker.id,
      relatedType: 'interview',
      relatedId: created.interview.id,
      variables,
    });
    const messages = [both.whatsapp, both.sms];
    if (!messages.some((message) => message.status !== 'failed' && message.status !== 'blocked')) {
      await this.cancelFailedOffer(created.interview.id, actor.id, now);
      throw new ServiceUnavailableException('The interview offer could not be delivered on WhatsApp or by SMS');
    }

    // Every attempt is kept (also a failed SMS): the hit rule below looks at which ones went.
    const messageLogIds = messages.map((message) => message.id).filter((id): id is string => Boolean(id));
    await this.prisma.$transaction(async (tx) => {
      await tx.interview.update({
        where: { id: created.interview.id },
        data: { offerMessageLogIds: messageLogIds },
      });
      await tx.candidateIntroduction.create({
        data: {
          businessId: vacancy.businessId,
          vacancyId: vacancy.id,
          jobSeekerId: seeker.id,
          shownByStaffId: proposer.id,
          shownAt: now,
          rank: match.rank,
          score: match.score,
          matchReasons: match.matchReasons as unknown as Prisma.InputJsonValue,
          channel: 'interview',
          messageLogId: messageLogIds[0],
        },
      });
    });
    await this.auditService.log({
      action: 'interview.offered',
      entityType: 'Interview',
      entityCode: created.interview.code,
      actorId: actor.id,
      city: vacancy.city,
      after: {
        status: 'offered',
        vacancyId: vacancy.id,
        businessId: vacancy.businessId,
        jobSeekerId: seeker.id,
        vacancyInterviewSlotId: slot.id,
        replyDueAt: replyDueAt.toISOString(),
      },
      changedFields: ['status', 'vacancyId', 'businessId', 'jobSeekerId', 'vacancyInterviewSlotId'],
      reason: 'Suitable candidate offered an interview slot',
    });
    if (followUp) {
      await this.auditService.log({
        action: 'interview.booked_for_agent',
        entityType: 'Interview',
        entityCode: created.interview.code,
        actorId: actor.id,
        city: vacancy.city,
        after: { bookedBy: actor.id, bookedByRole: actor.role, followUpAgentId: followUp.id },
        changedFields: ['proposedByStaffId'],
        reason: `Booked by ${actor.role} for ${followUp.name} (${followUp.code}), who follows up`,
      });
    }
    if (notFieldChecked) {
      await this.auditService.log({
        action: 'interview.booked_not_field_checked',
        entityType: 'Interview',
        entityCode: created.interview.code,
        actorId: actor.id,
        city: vacancy.city,
        after: { businessId: vacancy.businessId, verificationStatus: vacancy.business.verificationStatus ?? null, acknowledged: true },
        changedFields: ['businessId'],
        reason: 'Booked at a shop that paid the ₹499 but is not field-checked yet; the warning was confirmed',
      });
    }
    // Customer app notification (Agent C): an urgent push on top of the offer's call, SMS and
    // WhatsApp. The offer, its 48-hour clock and every hit rule are unchanged; never a contact attempt.
    await this.customerNotifications?.interviewOffered(created.interview.id);
    return { ...created.interview, offerMessageLogIds: messageLogIds };
  }

  /**
   * Laboura app (switch app_interviews; modules/app-meeting): both sides agreed a time, and the fees and the ID check are done.
   * The result is a normal confirmed interview under the business's (else the job seeker's) agent, so staff screens, "Change
   * time", the details message (processUnsentConfirmationDetails), results and placements work as for any other. No offer is
   * sent and no hit can come from a reply, because he already said yes. `onCreated` runs in the same transaction.
   */
  async bookFromApp(
    input: { vacancyId: string; jobSeekerId: string; startsAt: Date; endsAt: Date; now: Date },
    onCreated: (tx: Prisma.TransactionClient, interviewId: string) => Promise<void>,
  ): Promise<{ id: string; code: string }> {
    const vacancy = await this.prisma.vacancy.findUniqueOrThrow({ where: { id: input.vacancyId }, include: { business: true } });
    // An unusual vacancy can still wait for its check when the CEO has that check off for the app (switch app_business_check).
    if (!['open', 'pending_tl_check'].includes(vacancy.status)) throw new BadRequestException('This vacancy is not open any more');
    if (isBusinessSuspended(vacancy.business, input.now)) throw new BadRequestException(BUSINESS_SUSPENDED_MESSAGE);
    const seeker = await this.prisma.jobSeeker.findUniqueOrThrow({ where: { id: input.jobSeekerId } });
    await this.assertTermsCurrent(seeker.id);
    const agentId = agentForJobSeeker(seeker, null);
    const staffId = vacancy.business.accountAgentId ?? vacancy.business.leadCreatedByStaffId ?? agentId
      ?? (await this.prisma.staff.findFirst({ where: { role: 'ceo', status: 'active' }, orderBy: { createdAt: 'asc' }, select: { id: true } }))?.id;
    if (!staffId) throw new BadRequestException('No staff member can follow this interview');
    const code = await this.idService.generateCode('interview');
    const interview = await this.prisma.$transaction(async (tx) => {
      const slot = await tx.vacancyInterviewSlot.create({ data: { vacancyId: vacancy.id, startsAt: input.startsAt, endsAt: input.endsAt, capacity: null } });
      const created = await tx.interview.create({
        data: {
          code,
          vacancyId: vacancy.id,
          businessId: vacancy.businessId,
          jobSeekerId: seeker.id,
          vacancyInterviewSlotId: slot.id,
          slotStartsAt: slot.startsAt,
          slotEndsAt: slot.endsAt,
          proposedByStaffId: staffId,
          proposedAt: input.now,
          suitabilitySnapshot: { source: APP_INTERVIEW_SOURCE, trade: { vacancy: vacancy.tradeSkill }, slot: { id: slot.id, startsAt: slot.startsAt.toISOString(), endsAt: slot.endsAt.toISOString(), passed: true } },
          status: 'confirmed',
          offerSentAt: input.now,
          replyDueAt: input.startsAt,
          candidateRespondedAt: input.now,
          resultDueAt: resultChaseFrom(input.endsAt),
          agentAttendanceRequired: false,
          interviewType: 'at_shop',
        },
      });
      await recordStatusChange(tx, {
        subjectType: 'interview', subjectId: created.id, fromStatus: null, toStatus: 'confirmed',
        changedByStaffId: null, reason: 'agreed_in_laboura_app', changedAt: input.now,
      });
      await onCreated(tx, created.id);
      return created;
    });
    await this.auditService.log({
      actorId: staffId, action: 'interview.booked_in_app', entityType: 'Interview', entityCode: interview.code, city: vacancy.city,
      after: { status: 'confirmed', vacancyId: vacancy.id, businessId: vacancy.businessId, jobSeekerId: seeker.id, slotStartsAt: input.startsAt.toISOString() },
      changedFields: ['status'], reason: 'Both sides agreed the time in the Laboura app',
    });
    return { id: interview.id, code: interview.code };
  }

  /** His own answer in the Laboura app to "Did they select you?": kept like the link's answer, and staff are told when it differs. */
  async recordCandidateAnswerFromApp(interviewId: string, selected: boolean, now: Date): Promise<void> {
    await this.prisma.interview.updateMany({
      where: { id: interviewId, OR: [{ candidateCheckAnswer: null }, { candidateCheckAnswer: 'no_answer' }] },
      data: { candidateCheckAnswer: selected ? 'offered_yes' : 'offered_no', candidateCheckAt: now },
    });
    await this.raiseMismatchIfNeeded(interviewId, null);
  }

  async list(staffId: string, filters: { vacancyId?: string; agentId?: string; status?: string } = {}) {
    const actor = await this.prisma.staff.findUnique({ where: { id: staffId } });
    if (!actor) throw new NotFoundException('Staff not found');
    if (!['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'].includes(actor.role)) {
      throw new ForbiddenException('This staff role cannot view interviews');
    }
    const where: Prisma.InterviewWhereInput = {};
    if (filters.status) where.status = queryText(filters.status, 'status');
    if (filters.vacancyId) {
      const vacancy = await this.prisma.vacancy.findFirst({
        where: filters.vacancyId.startsWith('VC-') ? { code: filters.vacancyId } : { id: filters.vacancyId },
        select: { id: true },
      });
      if (!vacancy) throw new NotFoundException('Vacancy not found');
      where.vacancyId = vacancy.id;
    }

    if (actor.role === 'call_agent' || actor.role === 'field_agent') {
      if (filters.agentId && filters.agentId !== actor.id) throw new ForbiddenException('You can only view your own interviews');
      where.proposedByStaffId = actor.id;
    } else if (actor.role === 'team_lead') {
      const teamIds = await new OwnTeam(this.prisma).memberIds(actor.id);
      if (filters.agentId && !teamIds.includes(filters.agentId)) throw new ForbiddenException('You can only view interviews proposed by your team');
      where.proposedByStaffId = filters.agentId ?? { in: teamIds };
    } else if (actor.role === 'manager') {
      // His reporting tree's interviews and those with no owner yet (AGENTS.md §7, rev 182).
      where.AND = [(await managerRecordWheres(this.prisma, actor.id)).interview];
      if (filters.agentId) where.proposedByStaffId = queryText(filters.agentId, 'agentId');
    } else if (filters.agentId) {
      where.proposedByStaffId = queryText(filters.agentId, 'agentId');
    }

    const rows = await this.prisma.interview.findMany({
      // 23 Dec 2026: an interview of a banned job seeker is not listed.
      where: { AND: [where, SEEKER_NOT_BANNED] },
      include: {
        jobSeeker: { select: { id: true, code: true, name: true } },
        vacancy: { select: { id: true, code: true, tradeSkill: true, roleTitle: true } },
        placement: { select: { id: true, code: true, status: true, paymentDueAt: true, paidAt: true } },
        // 4 Dec 2026: "Rescheduled to <time>" and the chain it belongs to.
        rescheduledTo: { select: { id: true, code: true, status: true, slotStartsAt: true, slotEndsAt: true, interviewType: true } },
        rescheduledFrom: { select: { id: true, code: true, slotStartsAt: true, rescheduleAskedBy: true, rescheduleReason: true } },
      },
      orderBy: { slotStartsAt: 'desc' },
    });
    // 22 Dec 2026 (switch pay_before_interview): paid / unpaid words only (never an amount). Empty when the switch is off.
    const payGateRows = (await this.payGates?.numbersHeldFor(rows.map((r) => ({ jobSeekerId: r.jobSeekerId, businessId: r.businessId })))) ?? new Map();
    return Promise.all(rows.map(async (interview) => {
      const gate = payGateRows.get(`${interview.jobSeekerId}:${interview.businessId}`);
      const payGate = gate
        ? { seeker: gate.seeker, detailsSent: Boolean(interview.businessDetailsSentAt), numbersMayBeShared: gate.reason === null, numbersReason: gate.reason }
        : null;
      const answeredOfferCall = interview.status === 'offered'
        ? await this.prisma.callRecord.findFirst({
          where: {
            subjectType: 'job_seeker', subjectId: interview.jobSeekerId, purpose: 'offer', answered: true,
            OR: [
              { startedAt: { gte: interview.offerSentAt } },
              { startedAt: null, createdAt: { gte: interview.offerSentAt } },
            ],
          },
          orderBy: { createdAt: 'desc' }, select: { id: true },
        })
        : null;
      return { ...interview, answeredOfferCallId: answeredOfferCall?.id ?? null, ...(payGate ? { payGate } : {}) };
    }));
  }

  async listSlots(vacancyRef: string, staffId: string) {
    const actor = await this.prisma.staff.findUnique({ where: { id: staffId } });
    if (!actor) throw new NotFoundException('Staff not found');
    if (!['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'].includes(actor.role)) {
      throw new ForbiddenException('This staff role cannot view interview slots');
    }
    const vacancy = await this.prisma.vacancy.findFirst({
      where: vacancyRef.startsWith('VC-') ? { code: vacancyRef } : { id: vacancyRef },
      select: { id: true, replacementForPlacementId: true },
    });
    if (!vacancy) throw new NotFoundException('Vacancy not found');
    const slots = await this.prisma.vacancyInterviewSlot.findMany({
      where: { vacancyId: vacancy.id, startsAt: { gt: this.clock.now() } },
      orderBy: { startsAt: 'asc' },
    });
    return Promise.all(slots.map(async (slot) => {
      const booked = await this.prisma.interview.count({
        where: { vacancyInterviewSlotId: slot.id, status: { in: ['offered', 'confirmed'] } },
      });
      return { ...slot, booked, remainingCapacity: slot.capacity === null ? null : Math.max(0, slot.capacity - booked) };
    }));
  }

  async respondFromLink(token: string, answer: 'yes' | 'no') {
    if (!['yes', 'no'].includes(answer)) throw new BadRequestException('answer must be yes or no');
    const link = await this.consentLinks.validateInterviewActionToken(token, 'candidate_reply');
    const result = await this.applyCandidateReply(link.interviewId, answer === 'yes', null, null);
    await this.consentLinks.consumeInterviewActionToken(token, 'candidate_reply');
    return result;
  }

  /**
   * Customer app v3 (owner, 6 Dec 2026): the job seeker answers his offer inside the Laboura app.
   * Exactly the rules of the offer link page (P03): the 48-hour window, "yes after the slot ended",
   * re-consent, a suspended business, the hit on "no" (not when below his guaranteed floor). The
   * caller (CustomerJourneyService) has already checked that this interview is his own.
   */
  async respondFromApp(interviewId: string, accepted: boolean, reason: string | null) {
    return this.applyCandidateReply(interviewId, accepted, null, reason);
  }

  /** Whether saying "no" to this offer would be a hit (false when it is below his guaranteed floor). */
  async declineWouldBeHit(interviewId: string): Promise<boolean> {
    const interview = await this.prisma.interview.findUnique({
      where: { id: interviewId },
      select: {
        vacancy: { select: { salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true } },
        jobSeeker: { select: { guaranteeFloorPaise: true, minSalary: true, salaryPeriod: true } },
      },
    });
    if (!interview) throw new NotFoundException('Interview not found');
    return !(await this.offerIsBelowGuaranteeFloor(interview));
  }

  async validateCandidateReplyLink(token: string) {
    return this.consentLinks.validateInterviewActionToken(token, 'candidate_reply');
  }

  /**
   * What the offer page (P03) shows before he replies: job, area, salary,
   * shift, interview time and the reply deadline — never the business name or
   * address (those come only after he says yes).
   */
  async candidateReplyDetails(token: string) {
    let interviewId: string;
    let usedLink = false;
    try {
      interviewId = (await this.validateCandidateReplyLink(token)).interviewId;
    } catch (error) {
      // 5 Dec (PR 270 review): his late "yes" used the link up; opening it again still shows
      // "This interview time has passed. We'll call you with a new time." until he is given a
      // new time or the interview is cancelled. Any other used link stays closed.
      if (!(error instanceof BadRequestException) || error.message !== 'Consent link has already been used') throw error;
      interviewId = (await this.consentLinks.readUsedInterviewActionToken(token, 'candidate_reply')).interviewId;
      usedLink = true;
    }
    const interview = await this.prisma.interview.findUnique({
      where: { id: interviewId }, include: { business: true, jobSeeker: true, vacancy: true },
    });
    if (usedLink && (!interview || interview.status !== 'offered' || !interview.needsNewTimeAt)) {
      throw new BadRequestException('Consent link has already been used');
    }
    if (!interview) throw new NotFoundException('Interview not found');
    return {
      firstName: firstNameOf(interview.jobSeeker.name),
      job: interview.vacancy.roleTitle?.trim() || interview.vacancy.tradeSkill,
      area: interview.vacancy.locality || interview.business.locality || '',
      salaryMinPaise: interview.vacancy.salaryMinPaise,
      salaryMaxPaise: interview.vacancy.salaryMaxPaise ?? interview.vacancy.salaryMinPaise,
      salaryPeriod: interview.vacancy.salaryPeriod ?? 'monthly',
      shift: interview.vacancy.shift ?? null,
      slotStartsAt: interview.slotStartsAt,
      slotEndsAt: interview.slotEndsAt,
      replyDueAt: interview.replyDueAt,
      // 4 Dec: the hours this offer gave him to reply (PricingPolicy.offerReplyHours when it was
      // sent), for "not replying within 48 hours" when the interview comes before replyDueAt.
      replyHours: Math.round((interview.replyDueAt.getTime() - interview.offerSentAt.getTime()) / 3_600_000),
      awaitingReply: interview.status === 'offered' && !interview.candidateRespondedAt,
      // 4 Dec 2026: he said yes after the interview time had passed; his agent calls with a new time.
      needsNewTime: Boolean(interview.needsNewTimeAt),
      /** Saying no to an offer below his guaranteed salary floor is never a hit. */
      belowGuaranteeFloor: await this.offerIsBelowGuaranteeFloor(interview),
      // B9f (rev 212): told before the interview that the workplace is a home, and how this interview happens.
      workplaceIsHome: interview.business.runsFromHome,
      interviewType: interview.interviewType,
      language: PRODUCT_LANGUAGE,
    };
  }

  /** What the owner's result page (P05) shows: who, where, when, and the slot. */
  async ownerResultDetails(token: string) {
    const link = await this.validateOwnerResultLink(token);
    const interview = await this.prisma.interview.findUnique({
      where: { id: link.interviewId }, include: { business: true, jobSeeker: true, vacancy: true },
    });
    if (!interview) throw new NotFoundException('Interview not found');
    // 12 Dec 2026: no answer-by time is shown to the owner. `answerBy` stays null and `resultOverdue`
    // false so an older page never asks for a time; `resultDueAt` is the staff chase-from time only.
    return {
      candidateFirstName: firstNameOf(interview.jobSeeker.name),
      businessName: interview.business.name,
      job: interview.vacancy.roleTitle?.trim() || interview.vacancy.tradeSkill,
      slotStartsAt: interview.slotStartsAt,
      slotEndsAt: interview.slotEndsAt,
      resultDueAt: interview.resultDueAt,
      answerBy: null,
      resultOverdue: false,
      vacancySalaryMinPaise: interview.vacancy.salaryPeriod === 'daily' ? null : interview.vacancy.salaryMinPaise,
      // 21 Dec 2026: what "Selected" checks the salary against (the page shows the minimum-wage tick and the lower-salary note).
      ...(await this.selectedSalaryLimits(interview)),
      maskedPhone: `******${link.phone.replace(/\D/g, '').slice(-4)}`,
      awaitingResult: interview.status === 'confirmed' && !interview.resultRecordedAt,
      reasons: NOT_SELECTED_REASONS,
      language: PRODUCT_LANGUAGE,
    };
  }

  /** What "Did they offer you the job?" (P06) shows: his first name and the business. */
  async candidateCheckDetails(token: string) {
    const link = await this.validateCandidateCheckLink(token);
    const interview = await this.prisma.interview.findUnique({
      where: { id: link.interviewId }, include: { business: true, jobSeeker: true },
    });
    if (!interview) throw new NotFoundException('Interview not found');
    return {
      firstName: firstNameOf(interview.jobSeeker.name),
      businessName: interview.business.name,
      slotStartsAt: interview.slotStartsAt,
      answered: interview.candidateCheckAnswer === 'offered_yes' || interview.candidateCheckAnswer === 'offered_no',
      // 25 Nov (rev 211, B6): the second question, at the first interview(s) of a business.
      askShopCheck: interview.shopCheckAsked && !interview.shopCheckAnswer,
      language: PRODUCT_LANGUAGE,
    };
  }

  async respondFromCall(
    interviewId: string,
    callRecordId: string,
    answer: 'accepted_offer' | 'rejected_offer',
    reason: string | undefined,
    staffId: string,
  ) {
    if (!['accepted_offer', 'rejected_offer'].includes(answer)) {
      throw new BadRequestException('answer must be accepted_offer or rejected_offer');
    }
    if (answer === 'rejected_offer' && !reason?.trim()) {
      throw new BadRequestException('A reason is required when declining an interview offer by call');
    }
    const interview = await this.prisma.interview.findUnique({ where: { id: interviewId } });
    if (!interview || interview.status !== 'offered') throw new BadRequestException('This interview is no longer awaiting a reply');
    const actor = await this.prisma.staff.findUnique({ where: { id: staffId } });
    if (!actor) throw new NotFoundException('Staff not found');
    await this.calls.recordOutcome(
      { id: staffId, role: actor.role },
      callRecordId,
      { agentOutcome: answer, reason },
    );
    const call = await this.prisma.callRecord.findUnique({ where: { id: callRecordId } });
    if (!call || call.purpose !== 'offer' || call.subjectType !== 'job_seeker' ||
        call.subjectId !== interview.jobSeekerId || !call.answered ||
        (call.startedAt ?? call.createdAt).getTime() < interview.offerSentAt.getTime()) {
      throw new BadRequestException('Reply must be recorded on an answered offer call to this candidate after the offer was sent');
    }
    return this.applyCandidateReply(interviewId, answer === 'accepted_offer', call.id, reason?.trim() ?? null);
  }

  async processDueReplies(now = this.clock.now()) {
    const due = await this.prisma.interview.findMany({
      // 4 Dec 2026: a "yes" that came after the slot ended is a reply (no no-reply hit): it waits for a new time.
      where: { status: 'offered', replyDueAt: { lte: now }, candidateRespondedAt: null, needsNewTimeAt: null },
      orderBy: { replyDueAt: 'asc' },
    });
    let processed = 0;
    for (const interview of due) {
      const call = await this.prisma.callRecord.findFirst({
        where: {
          subjectType: 'job_seeker', subjectId: interview.jobSeekerId, purpose: 'offer',
          OR: [
            { startedAt: { gte: interview.offerSentAt } },
            { startedAt: null, createdAt: { gte: interview.offerSentAt } },
          ],
        },
        orderBy: { createdAt: 'asc' },
      });
      const sentMessages = await this.prisma.messageLog.findMany({
        where: { id: { in: interview.offerMessageLogIds }, status: { in: ['sent', 'delivered', 'read'] } },
        select: { channel: true },
      });
      // Owner, 3 Dec 2026: a call plus a WhatsApp message (or an SMS, once SMS exists) is enough for an
      // unanswered offer to count as a hit; SMS is no longer required.
      const offerWentOut = sentMessages.some((message) => message.channel === 'whatsapp' || message.channel === 'sms');
      const nextStatus = call && offerWentOut ? 'no_reply' : 'cancelled';
      const updated = await this.prisma.$transaction(async (tx) => {
        const changed = await tx.interview.updateMany({
          where: { id: interview.id, status: 'offered', candidateRespondedAt: null, needsNewTimeAt: null },
          data: {
            status: nextStatus,
            cancelReason: nextStatus === 'cancelled' ? 'offer_not_followed_up' : null,
          },
        });
        if (changed.count !== 1) return false;
        await recordStatusChange(tx, {
          subjectType: 'interview', subjectId: interview.id, fromStatus: 'offered', toStatus: nextStatus,
          changedByStaffId: null,
          reason: nextStatus === 'cancelled' ? 'offer_not_followed_up' : 'reply_deadline_elapsed_after_offer_attempt',
          changedAt: now,
        });
        return true;
      });
      if (!updated) continue;
      if (nextStatus === 'no_reply') {
        await this.jobSeekerService.recordHit(
          interview.jobSeekerId, 'offer_no_reply', 'Candidate did not reply by the offer deadline', 'system', undefined,
          { interviewId: interview.id, callRecordId: call?.id },
        );
      }
      processed += 1;
    }
    return { processed };
  }

  /**
   * C2-07 (CEO check 5 Dec 2026): a result-due / overdue reminder raised before results closed
   * them (Stage 1 closes them only when a new result is recorded) stays open although its interview
   * has a result (FL-00070). This closes, once, every open reminder whose interview already has a
   * result, or was moved to a new time or cancelled. Idempotent (only open flags; the system's
   * resolution). Runs with the result-deadline sweep.
   */
  async closeAnsweredResultReminders(): Promise<number> {
    try {
      let closed = 0;
      // Codex on #287: every open reminder, page by page (500 at a time, by id), not only the first page.
      let cursor: string | null = null;
      for (;;) {
        const open: Array<{ id: string; subjectId: string }> = (await this.prisma.reviewFlag.findMany({
          where: { kind: { in: [...RESULT_REMINDER_FLAG_KINDS] }, subjectType: 'interview', status: 'open', ...(cursor ? { id: { gt: cursor } } : {}) },
          select: { id: true, subjectId: true },
          orderBy: { id: 'asc' },
          take: 500,
        })) ?? [];
        if (!open.length) break;
        cursor = open[open.length - 1].id;
        closed += await this.closeAnsweredPage(open);
        if (open.length < 500) break;
      }
      return closed;
    } catch (error) {
      this.resultReminderLogger.warn(`Closing answered result reminders failed: ${(error as Error).message}`);
      return 0;
    }
  }

  private async closeAnsweredPage(open: Array<{ id: string; subjectId: string }>): Promise<number> {
    const interviews = await this.prisma.interview.findMany({
      where: { id: { in: [...new Set(open.map((f) => f.subjectId))] } },
      select: { id: true, status: true, result: true, resultRecordedAt: true },
    });
    const byId = new Map(interviews.map((i) => [i.id, i]));
    let closed = 0;
    for (const flag of open) {
      const interview = byId.get(flag.subjectId);
      if (!interview) continue;
      let resolution: string | null = null;
      if (interview.resultRecordedAt) {
        const label = interview.result ? RESULT_LABELS[interview.result] ?? interview.result.replace(/_/g, ' ') : null;
        resolution = label ? `The interview result was recorded (${label})` : 'The interview result was recorded';
      } else if (interview.status === 'rescheduled') {
        resolution = 'The interview was moved to a new time';
      } else if (interview.status === 'cancelled') {
        resolution = 'The interview was cancelled';
      }
      if (!resolution) continue;
      await this.reviewFlags.resolveAutomatically(flag.id, resolution);
      closed += 1;
    }
    return closed;
  }

  async processResultDeadlines(now = this.clock.now()) {
    await this.closeAnsweredResultReminders();
    const policy = await this.pricingService.current();
    const checkWindowStart = new Date(now.getTime() - policy.interviewResultCloseHours * 60 * 60 * 1000);
    const interviews = await this.prisma.interview.findMany({
      where: {
        OR: [
          { status: 'confirmed' },
          // 21 Dec 2026: the owner gave his result before the slot ended (or before this sweep sent the request), so no
          // request went and the candidate was never asked. He is asked now, once, while his answer link can still open.
          {
            status: { in: [...EARLY_RESULT_STATUSES] }, resultRecordedAt: { not: null }, resultRequestSentAt: null, candidateCheckSentAt: null,
            slotEndsAt: { lte: now, gt: checkWindowStart },
          },
        ],
      },
      include: { business: true, jobSeeker: true, vacancy: true },
      orderBy: { slotEndsAt: 'asc' },
    });
    let requestsSent = 0;
    let dueNotices = 0;
    let overdueFlags = 0;
    let closed = 0;
    let candidateChecksSent = 0;
    for (const interview of interviews) {
      if (interview.status !== 'confirmed') {
        if (await this.sendLateCandidateOfferCheck(interview, now, checkWindowStart)) candidateChecksSent += 1;
        continue;
      }
      let raisedReminder = false;
      if (!interview.resultRequestSentAt && interview.slotEndsAt.getTime() <= now.getTime()) {
        await this.sendOwnerResultRequest(interview, now, policy.interviewResultCloseHours);
        requestsSent += 1;
      }
      if (!interview.resultRecordedAt && interview.resultDueAt.getTime() <= now.getTime()) {
        const agentId = interview.business.accountAgentId ?? interview.business.leadCreatedByStaffId;
        if (agentId && await this.raiseFlagOnce(
          'interview_result_due', 'interview', interview.id, agentId,
          { businessId: interview.businessId, interviewId: interview.id, action: 'Call the business owner to record the interview result' },
        )) { dueNotices += 1; raisedReminder = true; }
      }
      const escalatesAt = interview.slotEndsAt.getTime() + policy.interviewResultEscalateHours * 60 * 60 * 1000;
      if (!interview.resultRecordedAt && escalatesAt <= now.getTime()) {
        const agentId = interview.business.accountAgentId ?? interview.business.leadCreatedByStaffId;
        if (agentId && await this.raiseFlagOnce(
          'interview_result_overdue', 'interview', interview.id, agentId,
          { businessId: interview.businessId, interviewId: interview.id, overdueHours: policy.interviewResultEscalateHours },
        )) { overdueFlags += 1; raisedReminder = true; }
      }
      // The list above was read at the start of the sweep: a result recorded since then answers the
      // reminders just raised, so they close at once instead of staying open.
      if (raisedReminder) await this.closeResultRemindersIfRecorded(interview.id);
      const closesAt = interview.slotEndsAt.getTime() + policy.interviewResultCloseHours * 60 * 60 * 1000;
      if (!interview.resultRecordedAt && closesAt <= now.getTime()) {
        const changed = await this.prisma.$transaction(async (tx) => {
          const result = await tx.interview.updateMany({
            where: { id: interview.id, status: 'confirmed', resultRecordedAt: null },
            data: { status: 'no_result', candidateCheckAnswer: interview.candidateCheckAnswer ?? 'no_answer' },
          });
          if (result.count !== 1) return false;
          await recordStatusChange(tx, {
            subjectType: 'interview', subjectId: interview.id, fromStatus: 'confirmed', toStatus: 'no_result',
            changedByStaffId: null, reason: 'Owner result window closed without a recorded result', changedAt: now,
          });
          return true;
        });
        if (changed) {
          await this.raiseFlagOnce(
            'interview_no_result', 'business', interview.businessId,
            interview.business.accountAgentId ?? interview.business.leadCreatedByStaffId,
            { interviewId: interview.id },
          );
          await this.raiseMismatchIfNeeded(interview.id, interview.business.accountAgentId ?? interview.business.leadCreatedByStaffId);
          closed += 1;
        }
      }
    }
    return { requestsSent, dueNotices, overdueFlags, closed, candidateChecksSent };
  }

  /**
   * AGENTS.md §6 "The candidate is asked at the end of the slot whether they were offered the job", whatever the owner
   * said (21 Dec 2026, business scenario test: an owner who said "Not selected" in the app while the walk-in window was
   * still open, then hired the person directly, was never checked). Claimed once (candidateCheckSentAt), so two sweeps
   * never send it twice. His "yes" against the owner's "not selected" raises interview_result_mismatch as before.
   */
  private async sendLateCandidateOfferCheck(
    interview: Prisma.InterviewGetPayload<{ include: { business: true; jobSeeker: true; vacancy: true } }>,
    now: Date,
    checkWindowStart: Date,
  ): Promise<boolean> {
    if (!interview.resultRecordedAt || interview.resultRequestSentAt || interview.candidateCheckSentAt) return false;
    if (interview.slotEndsAt.getTime() > now.getTime() || interview.slotEndsAt.getTime() <= checkWindowStart.getTime()) return false;
    const claimed = await this.prisma.interview.updateMany({
      where: { id: interview.id, resultRequestSentAt: null, candidateCheckSentAt: null, resultRecordedAt: { not: null } },
      data: { candidateCheckSentAt: now },
    });
    if (claimed.count !== 1) return false;
    try {
      await this.sendCandidateOfferCheck(interview);
      return true;
    } catch (error) {
      // One failed send never stops the sweep for the other interviews.
      this.resultReminderLogger.warn(`The candidate offer check for interview ${interview.id} could not be sent: ${(error as Error).message}`);
      return false;
    }
  }

  async validateOwnerResultLink(token: string) {
    return this.consentLinks.validateInterviewActionToken(token, 'owner_result');
  }

  async sendOwnerResultOtp(token: string, channel?: 'whatsapp' | 'sms') {
    await this.validateOwnerResultLink(token);
    return this.consentLinks.sendOtp(token, channel);
  }

  async validateCandidateCheckLink(token: string) {
    return this.consentLinks.validateInterviewActionToken(token, 'candidate_check');
  }

  async submitOwnerResult(token: string, input: {
    otpRequestId: string;
    otpCode: string;
    result: 'selected' | 'not_selected' | 'candidate_no_show';
    resultReason?: string;
    selectedSalaryPaise?: number;
    selectedJoiningDate?: string;
    ownerToldMinimumWage?: boolean;
  }) {
    // 21 Dec 2026: a salary below the legal minimum without the tick is refused before the owner's code is used up.
    if (input.result === 'selected') {
      const pending = await this.consentLinks.validateInterviewActionToken(token, 'owner_result');
      const before = await this.prisma.interview.findUnique({ where: { id: pending.interviewId }, include: { business: true, jobSeeker: true, vacancy: true } });
      if (before) await this.assertSelectedSalaryAllowed(before, input);
    }
    const link = await this.consentLinks.verifyInterviewOwnerOtp(token, input.otpRequestId, input.otpCode);
    const interview = await this.prisma.interview.findUnique({
      where: { id: link.interviewId }, include: { business: true, jobSeeker: true, vacancy: true },
    });
    if (!interview || interview.status !== 'confirmed' || interview.resultRecordedAt) {
      throw new BadRequestException('This interview is no longer awaiting an owner result');
    }
    const resultPhone = interview.vacancy.branchId
      ? (await this.prisma.businessBranch.findUnique({ where: { id: interview.vacancy.branchId } }))?.contactPersonPhone
      : interview.business.phone;
    if (!resultPhone || !sameIndianMobile(resultPhone, link.phone)) {
      throw new BadRequestException('The owner phone changed after this result link was issued');
    }
    const result = await this.applyOwnerResult(interview.id, input, {
      otpRequestId: input.otpRequestId,
      recordedByStaffId: null,
      reason: 'Business owner verified by OTP on the business phone',
      source: RESULT_SOURCE_OWNER_LINK,
    }, interview);
    await this.consentLinks.consumeInterviewActionToken(token, 'owner_result');
    return result;
  }

  /**
   * Records the owner's result once the owner has proved it by OTP — from the
   * result link (P05) or in the shop on the field agent's phone (FA15f/FA15s,
   * decided 9 Nov). Selected creates the placement and sends the fee link at once.
   */
  async applyOwnerResult(
    interviewId: string,
    input: {
      result: 'selected' | 'not_selected' | 'candidate_no_show';
      resultReason?: string;
      selectedSalaryPaise?: number;
      selectedJoiningDate?: string;
      /** The owner ticked that he was told about the legal minimum wage (needed for a salary below it). */
      ownerToldMinimumWage?: boolean;
    },
    meta: {
      otpRequestId: string | null;
      recordedByStaffId: string | null;
      reason: string;
      /** How it was recorded (stored on the interview and named in the audit row). */
      source: ResultSource;
      /** agent_call only: the agent's own answered call the result rests on. */
      callRecordId?: string | null;
      /** The agent's note: stored on the interview, never copied into the audit row. */
      note?: string | null;
      /**
       * A no-show recorded without the owner's code: the write itself refuses (count 0) when a field agent marked the
       * candidate arrived or he answered "offered yes" meanwhile, so a stale read can never cost him a hit.
       */
      guardNoShowAgainstCandidate?: boolean;
    },
    preloaded?: Prisma.InterviewGetPayload<{ include: { business: true; jobSeeker: true; vacancy: true } }>,
  ) {
    if (!['selected', 'not_selected', 'candidate_no_show'].includes(input.result)) {
      throw new BadRequestException('result must be selected, not_selected or candidate_no_show');
    }
    if (input.result === 'not_selected' && !(NOT_SELECTED_REASONS as readonly string[]).includes(input.resultReason ?? '')) {
      throw new BadRequestException('resultReason must be from the not-selected reason list');
    }
    if (input.result === 'selected' && (!Number.isSafeInteger(input.selectedSalaryPaise) || (input.selectedSalaryPaise ?? 0) <= 0)) {
      throw new BadRequestException('selectedSalaryPaise must be a positive whole number of paise');
    }
    const joiningDate = input.selectedJoiningDate ? new Date(input.selectedJoiningDate) : null;
    if (input.result === 'selected' && (!joiningDate || !Number.isFinite(joiningDate.getTime()))) {
      throw new BadRequestException('selectedJoiningDate is required for a selected result');
    }
    const interview = preloaded ?? await this.prisma.interview.findUnique({
      where: { id: interviewId }, include: { business: true, jobSeeker: true, vacancy: true },
    });
    if (!interview || interview.status !== 'confirmed' || interview.resultRecordedAt) {
      throw new BadRequestException('This interview is no longer awaiting an owner result');
    }
    const now = this.clock.now();
    // "Did not come" costs the job seeker his refund: like the field agent's "Didn't come", only once the
    // slot is over — a walk-in window can still be running when the owner opens the result in the app (26 Nov).
    if (input.result === 'candidate_no_show' && now.getTime() < interview.slotEndsAt.getTime()) {
      throw new BadRequestException('"Did not come" can be given once the interview time is over');
    }
    // M10 (rev 178): a suspended business selects no one (it interviews no one while suspended).
    if (input.result === 'selected' && isBusinessSuspended(interview.business, now)) throw new BadRequestException(BUSINESS_SUSPENDED_MESSAGE);
    // 21 Dec 2026: the selected salary against the legal minimum (tick needed) and the vacancy's own offer (flagged).
    // The paid-interview screen in the app (26 Dec 2026) has no tick: there it is never refused, and a salary below the
    // legal minimum is flagged for the business's agent and Team Lead like one below the offer.
    const fromApp = meta.source === RESULT_SOURCE_OWNER_APP;
    const salaryCheck = input.result === 'selected'
      ? await this.assertSelectedSalaryAllowed(interview, fromApp ? { ...input, ownerToldMinimumWage: true } : input)
      : null;
    const status = input.result === 'candidate_no_show' ? 'no_show' : 'completed';
    await this.prisma.$transaction(async (tx) => {
      const awaiting: Prisma.InterviewWhereInput = { id: interview.id, status: 'confirmed', resultRecordedAt: null };
      if (meta.guardNoShowAgainstCandidate && input.result === 'candidate_no_show') {
        awaiting.candidateArrivedAt = null;
        awaiting.OR = [{ candidateCheckAnswer: null }, { candidateCheckAnswer: { not: 'offered_yes' } }];
      }
      const updated = await tx.interview.updateMany({
        where: awaiting,
        data: {
          status,
          result: input.result,
          resultReason: input.result === 'not_selected' ? input.resultReason : null,
          resultOtpRequestId: meta.otpRequestId,
          resultRecordedAt: now,
          resultRecordedByStaffId: meta.recordedByStaffId,
          resultSource: meta.source,
          resultCallRecordId: meta.callRecordId ?? null,
          resultNote: meta.note ?? null,
          selectedSalaryPaise: input.result === 'selected' ? input.selectedSalaryPaise : null,
          selectedJoiningDate: input.result === 'selected' ? joiningDate : null,
          // The candidate may have answered "Did they offer you the job?" first; keep that answer.
          candidateCheckAnswer: interview.candidateCheckAnswer === 'offered_yes' || interview.candidateCheckAnswer === 'offered_no'
            ? interview.candidateCheckAnswer
            : 'no_answer',
        },
      });
      if (updated.count !== 1) throw new BadRequestException('This interview is no longer awaiting an owner result');
      await recordStatusChange(tx, {
        subjectType: 'interview', subjectId: interview.id, fromStatus: 'confirmed', toStatus: status,
        changedByStaffId: meta.recordedByStaffId, reason: 'Owner recorded the interview result by OTP', changedAt: now,
      });
      if (interview.vacancy.replacementForPlacementId) {
        if (input.result === 'not_selected') {
          await tx.replacementCandidate.updateMany({
            where: { interviewId: interview.id },
            data: {
              status: 'rejected',
              rejectionReason: input.resultReason,
              rejectedAt: now,
            },
          });
          const droppedPlacement = await tx.placement.findUnique({
            where: { id: interview.vacancy.replacementForPlacementId },
          });
          if (droppedPlacement) {
            const rootId = droppedPlacement.rootPlacementId ?? droppedPlacement.id;
            const replacementVacancies = await tx.vacancy.findMany({
              where: {
                OR: [
                  { replacementForPlacementId: rootId },
                  { replacementForPlacement: { rootPlacementId: rootId } },
                ],
              },
              select: { id: true },
            });
            const vacancyIds = replacementVacancies.map((v) => v.id);
            const notSelectedCount = await tx.interview.count({
              where: {
                vacancyId: { in: vacancyIds },
                result: 'not_selected',
              },
            });
            const policy = await this.pricingService.current();
            if (notSelectedCount >= policy.maxReplacementRejections) {
              const root = await tx.placement.findUnique({ where: { id: rootId } });
              await tx.placement.update({
                where: { id: rootId },
                data: {
                  status: 'guarantee_ended',
                  guaranteeEndedReason: 'two_rejections',
                },
              });
              await recordStatusChange(tx, {
                subjectType: 'placement',
                subjectId: rootId,
                fromStatus: root?.status ?? 'dropped_out',
                toStatus: 'guarantee_ended',
                changedByStaffId: null,
                changedAt: now,
                reason: 'two_rejections',
              });
              await tx.vacancy.update({
                where: { id: interview.vacancyId },
                data: { status: 'closed' },
              });
            }
          }
        }
      }
    });
    await this.auditService.log({
      actorId: meta.recordedByStaffId ?? interview.proposedByStaffId, action: RESULT_RECORDED_ACTION, entityType: 'Interview',
      entityCode: interview.code, city: interview.business.city,
      after: {
        status, result: input.result, resultReason: input.resultReason ?? null, selectedSalaryPaise: input.selectedSalaryPaise ?? null, selectedJoiningDate: joiningDate?.toISOString() ?? null,
        resultSource: meta.source, resultCallRecordId: meta.callRecordId ?? null,
        ...(salaryCheck ? {
          legalMinimumPaise: salaryCheck.legalMinimumPaise, belowLegalMinimum: salaryCheck.belowLegalMinimum,
          ownerToldMinimumWage: salaryCheck.belowLegalMinimum ? true : input.ownerToldMinimumWage === true,
          offeredSalaryFromPaise: salaryCheck.offeredFromPaise, belowOffer: salaryCheck.belowOffer,
        } : {}),
      },
      changedFields: ['status', 'result', 'resultReason', 'resultOtpRequestId', 'resultRecordedAt', 'selectedSalaryPaise', 'selectedJoiningDate', 'resultSource', 'resultCallRecordId', 'resultNote'],
      reason: meta.reason,
    });
    await this.closeResultReminders(interview.id, input.result);
    await this.closeResultChase(interview.id, now);
    // Customer app notification: selected or not selected (never for a no-show). Never throws, so the saved result stands.
    if (input.result !== 'candidate_no_show') await this.customerNotifications?.interviewResultRecorded(interview.id);
    if (input.result === 'not_selected') {
      await this.raiseMismatchIfNeeded(interview.id, interview.proposedByStaffId);
    }
    if (input.result === 'candidate_no_show') {
      await this.jobSeekerService.recordHit(interview.jobSeekerId, 'interview_no_show', undefined, 'system', undefined, { interviewId: interview.id });
    }
    const placement = input.result === 'selected'
      ? await this.placements.createAwaitingPaymentFromInterview(interview.id, now)
      : null;
    if (salaryCheck?.belowOffer || (fromApp && salaryCheck?.belowLegalMinimum)) await this.flagSalaryBelowOffer(interview, salaryCheck, meta.source, (placement as { id?: string } | null)?.id ?? null);
    // A replacement awaiting its salary-upgrade payment (D3) gets "joining confirmed" from the payment, not here.
    if (interview.vacancy.replacementForPlacementId && placement && joiningDate && placement.status !== 'awaiting_payment') {
      // Owner decision 5 Dec 2026: a future date with the weekday and the shift's start (joining-text.ts).
      const joiningText = joiningDateText(joiningDate, interview.vacancy.shiftStartTime ?? null);
      // WhatsApp first, SMS as backup (rev 211).
      await this.messagingService.sendPreferWhatsApp({
        template: 'joining_confirmed',
        subjectType: 'job_seeker',
        subjectId: interview.jobSeekerId,
        relatedType: 'placement',
        relatedId: placement.id,
        variables: {
          candidateName: interview.jobSeeker.name,
          businessName: interview.business.name,
          joiningDate: joiningText,
        },
      });
    }
    return { id: interview.id, status, result: input.result, placement };
  }

  /** The legal minimum and the vacancy's lowest offer (both monthly) a selected salary is checked against. */
  private async selectedSalaryLimits(interview: {
    business: { minimumWageZone: number | null };
    vacancy: { tradeSkill: string; salaryMinPaise: number | null; salaryPeriod: string | null };
  }): Promise<{ legalMinimumPaise: number; offeredSalaryFromPaise: number | null }> {
    const check = await this.checkSelectedSalary(interview, 0);
    return { legalMinimumPaise: check.legalMinimumPaise, offeredSalaryFromPaise: check.offeredFromPaise };
  }

  private async checkSelectedSalary(
    interview: {
      business: { minimumWageZone: number | null };
      vacancy: { tradeSkill: string; salaryMinPaise: number | null; salaryPeriod: string | null };
    },
    selectedSalaryPaise: number,
  ): Promise<SelectedSalaryCheck> {
    const policy = await this.pricingService.current();
    const trade = await this.prisma.trade.findFirst({
      where: { active: true, nameKey: tradeNameKey(interview.vacancy.tradeSkill ?? '') },
      select: { minimumWageLevel: true },
    });
    return selectedSalaryCheck(policy, {
      selectedSalaryPaise,
      zone: interview.business.minimumWageZone,
      level: trade?.minimumWageLevel ?? 'unskilled',
      vacancy: interview.vacancy,
    });
  }

  /**
   * 21 Dec 2026 (business scenario test): every path that records "Selected" (the owner's link and app, the field
   * agent in the shop, the agent's call) calls this before the owner's code is used up and again when it records.
   * Below the legal minimum for the vacancy's trade and the business's zone: refused unless the owner's tick that he
   * was told is sent (the vacancy form's rule: it warns and asks the tick, it never blocks with the tick). Returns the
   * check (null for any other result); the fee is still worked out from the salary given, as before.
   */
  async assertSelectedSalaryAllowed(
    interview: {
      business: { minimumWageZone: number | null };
      vacancy: { tradeSkill: string; salaryMinPaise: number | null; salaryPeriod: string | null };
    },
    input: { result?: string; selectedSalaryPaise?: number; ownerToldMinimumWage?: unknown },
  ): Promise<SelectedSalaryCheck | null> {
    if (input.result !== 'selected' || !Number.isSafeInteger(input.selectedSalaryPaise) || (input.selectedSalaryPaise ?? 0) <= 0) return null;
    const check = await this.checkSelectedSalary(interview, input.selectedSalaryPaise as number);
    if (check.belowLegalMinimum && input.ownerToldMinimumWage !== true) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: SELECTED_BELOW_MINIMUM_CODE,
        message: `This salary is below the legal minimum wage for this work (about ${formatINR(check.legalMinimumPaise)} a month). The owner is the employer and must pay at least the legal minimum. Tick that the owner was told to record it.`,
        legalMinimumPaise: check.legalMinimumPaise,
        selectedSalaryPaise: check.selectedSalaryPaise,
      });
    }
    return check;
  }

  /**
   * A selected salary below the vacancy's own lowest offer is recorded as given (no written rule blocks it) and flagged
   * for the business's agent and his Team Lead, who check it with the owner and the candidate. Never blocks the result.
   */
  private async flagSalaryBelowOffer(
    interview: { id: string; code: string; businessId: string; jobSeekerId: string; proposedByStaffId: string; business: { accountAgentId: string | null; leadCreatedByStaffId: string | null } },
    check: SelectedSalaryCheck,
    source: ResultSource,
    placementId: string | null,
  ): Promise<void> {
    try {
      await this.reviewFlags.raise({
        kind: SELECTED_SALARY_BELOW_OFFER_FLAG,
        subjectType: 'interview',
        subjectId: interview.id,
        raisedForStaffId: interview.business.accountAgentId ?? interview.business.leadCreatedByStaffId ?? interview.proposedByStaffId,
        details: {
          businessId: interview.businessId, interviewId: interview.id, interviewCode: interview.code, jobSeekerId: interview.jobSeekerId, placementId,
          selectedSalaryPaise: check.selectedSalaryPaise, offeredSalaryFromPaise: check.offeredFromPaise,
          legalMinimumPaise: check.legalMinimumPaise, belowLegalMinimum: check.belowLegalMinimum, resultSource: source,
          action: 'Check the salary with the owner and the candidate',
        },
      });
    } catch (error) {
      this.resultReminderLogger.warn(`Flagging the low selected salary of interview ${interview.id} failed: ${(error as Error).message}`);
    }
  }

  async submitCandidateOfferCheck(token: string, answer: 'yes' | 'no', shopAnswer?: 'yes' | 'no') {
    if (!['yes', 'no'].includes(answer)) throw new BadRequestException('answer must be yes or no');
    if (shopAnswer !== undefined && shopAnswer !== null && !['yes', 'no'].includes(shopAnswer)) throw new BadRequestException('shopAnswer must be yes or no');
    const link = await this.consentLinks.validateInterviewActionToken(token, 'candidate_check');
    const interview = await this.prisma.interview.findUnique({ where: { id: link.interviewId } });
    // He is asked at the same moment as the owner (Master Guide, "Stopping bypass"), so he may answer first.
    if (!interview || (!interview.resultRequestSentAt && !interview.resultRecordedAt)) {
      throw new BadRequestException('This interview is not waiting for your answer yet');
    }
    const now = this.clock.now();
    const updated = await this.prisma.interview.updateMany({
      where: { id: interview.id, candidateCheckAnswer: 'no_answer' },
      data: { candidateCheckAnswer: answer === 'yes' ? 'offered_yes' : 'offered_no', candidateCheckAt: now },
    });
    if (updated.count !== 1) throw new BadRequestException('This candidate check link has already been used');
    await this.consentLinks.consumeInterviewActionToken(token, 'candidate_check');
    await this.raiseMismatchIfNeeded(interview.id, null);
    // B6: "Was the shop real, at this address, and was the job as described?" on the same page.
    if (interview.shopCheckAsked && shopAnswer) await this.recordShopCheck(interview.id, shopAnswer, 'link', null, null);
    return { id: interview.id, candidateCheckAnswer: answer === 'yes' ? 'offered_yes' : 'offered_no' };
  }

  /**
   * 25 Nov (rev 211, B6): the call agent records the candidate's answer to "Was the shop real, at
   * this address, and was the job as described?" — said on a call (his own answered call to the
   * candidate after the interview) or written in a WhatsApp / SMS reply (his own conversation
   * with the candidate). Team Leads, Managers and the CEO may record it too.
   */
  async recordShopCheckByStaff(interviewId: string, actor: { id: string; role: string }, body: { answer?: unknown; channel?: unknown; callRecordId?: unknown; note?: unknown }) {
    const answer = body.answer;
    if (answer !== 'yes' && answer !== 'no') throw new BadRequestException('answer must be yes or no');
    const channel = body.channel === 'whatsapp' ? 'whatsapp' : 'call';
    const interview = await this.prisma.interview.findUnique({ where: { id: interviewId } });
    if (!interview) throw new NotFoundException('Interview not found');
    if (!interview.shopCheckAsked) throw new BadRequestException('This interview is not asked the shop question (only the first interview at a business)');
    if (interview.shopCheckAnswer) throw new BadRequestException('The candidate already answered the shop question');
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) || null : null;
    if (answer === 'no' && !note) throw new BadRequestException('Write what the candidate said (a note is required for "No")');
    if (!['team_lead', 'manager', 'ceo'].includes(actor.role)) {
      if (channel === 'call') {
        const callId = typeof body.callRecordId === 'string' ? body.callRecordId : '';
        // Without an id: his own latest answered call to this candidate since the interview.
        const call = callId
          ? await this.prisma.callRecord.findUnique({ where: { id: callId } })
          : await this.prisma.callRecord.findFirst({
            where: { staffId: actor.id, subjectType: 'job_seeker', subjectId: interview.jobSeekerId, answered: true, startedAt: { gte: interview.slotStartsAt } },
            orderBy: { startedAt: 'desc' },
          });
        if (!call || call.staffId !== actor.id || call.subjectType !== 'job_seeker' || call.subjectId !== interview.jobSeekerId || !call.answered
          || (call.startedAt ?? call.createdAt).getTime() < interview.slotStartsAt.getTime()) {
          throw new ForbiddenException('Record it on your own answered call to this candidate after the interview');
        }
      } else {
        const conversation = await this.prisma.whatsAppConversation.findFirst({
          where: { subjectType: 'job_seeker', subjectId: interview.jobSeekerId, assignedStaffId: actor.id },
          select: { id: true },
        });
        if (!conversation) throw new ForbiddenException('Record a WhatsApp reply from your own conversation with this candidate');
      }
    }
    await this.recordShopCheck(interview.id, answer, channel, actor.id, note);
    return this.prisma.interview.findUniqueOrThrow({
      where: { id: interview.id },
      select: { id: true, shopCheckAnswer: true, shopCheckAt: true, shopCheckChannel: true },
    });
  }

  /**
   * Saves the answer once. "No" pauses the business at once (by the system), raises the Team
   * Lead's bell and review item with the candidate's answer, and asks for a field visit.
   */
  private async recordShopCheck(interviewId: string, answer: 'yes' | 'no', channel: 'link' | 'call' | 'whatsapp', staffId: string | null, note: string | null) {
    const now = this.clock.now();
    const saved = await this.prisma.interview.updateMany({
      where: { id: interviewId, shopCheckAsked: true, shopCheckAnswer: null },
      data: { shopCheckAnswer: answer, shopCheckAt: now, shopCheckChannel: channel, shopCheckByStaffId: staffId, shopCheckNote: note },
    });
    if (saved.count !== 1) return;
    const interview = await this.prisma.interview.findUniqueOrThrow({ where: { id: interviewId }, include: { business: true, jobSeeker: { select: { code: true } } } });
    await this.auditService.log({
      actorId: staffId ?? 'system',
      action: 'interview.shop_check_answered',
      entityType: 'interview',
      entityCode: interview.id,
      after: { shopCheckAnswer: answer, channel, businessCode: interview.business.code },
      changedFields: ['shopCheckAnswer', 'shopCheckAt', 'shopCheckChannel'],
      reason: 'Candidate answered "Was the shop real, at this address, and was the job as described?"',
      city: interview.business.city,
    });
    if (answer !== 'no') return;
    const business = interview.business;
    const reason = 'A candidate said after the first interview that the shop was not real, not at this address or the job not as described';
    const paused = await this.prisma.business.updateMany({
      where: { id: business.id, pausedAt: null },
      data: { pausedAt: now, pausedByStaffId: null, pauseReason: reason },
    });
    if (paused.count === 1) {
      await this.auditService.log({
        actorId: 'system',
        action: 'business.paused',
        entityType: 'business',
        entityCode: business.code,
        before: { pausedAt: null, pausedByStaffId: null },
        after: { pausedAt: now.toISOString(), pausedBy: 'system', verificationStatus: business.verificationStatus, interviewId },
        changedFields: ['pausedAt', 'pausedByStaffId', 'pauseReason'],
        reason,
        city: business.city,
      });
    }
    await this.reviewFlags.raise({
      kind: 'candidate_shop_report',
      subjectType: 'business',
      subjectId: business.id,
      raisedForStaffId: business.accountAgentId ?? business.leadCreatedByStaffId ?? interview.proposedByStaffId,
      details: { businessCode: business.code, interviewId, jobSeekerCode: interview.jobSeeker.code, channel, candidateSaid: note ?? 'No (answered on the link)' },
    });
    await this.businessVerification.requestCandidateReportVisit(business.id, interviewId);
  }

  /**
   * "Resend the result link to the owner" (4 Dec 2026): once the slot has ended and the owner's
   * result request went (resultRequestSentAt) with no result yet, a staff member sends the owner a
   * fresh owner-result link — a new owner_result token with the same expiry as the automatic one
   * (slot end + interviewResultCloseHours), the same template (interview_result_request), WhatsApp
   * first. At most once per RESULT_LINK_RESEND_MINUTES per interview, audited. Who: the field agent
   * whose business it is (account agent) or who booked it, call agents, a Team Lead for his own
   * team, a Manager inside his tree, the CEO. In test mode the answer carries the link
   * (TestModeLinkInterceptor), so the yellow test banner shows it.
   */
  async resendOwnerResultLink(interviewId: string, actor: { id: string; role: string }, now: Date = this.clock.now()) {
    const interview = await this.prisma.interview.findUnique({
      where: { id: interviewId },
      include: { business: true, jobSeeker: true, vacancy: true },
    });
    if (!interview) throw new NotFoundException('Interview not found');
    await this.assertCanResendResultLink(interview, actor);
    if (interview.status !== 'confirmed' || interview.resultRecordedAt || interview.result) {
      throw codedError(HttpStatus.CONFLICT, 'RESULT_NOT_AWAITED', 'This interview is no longer waiting for the owner\'s result');
    }
    if (!interview.resultRequestSentAt) {
      throw codedError(HttpStatus.CONFLICT, 'RESULT_REQUEST_NOT_SENT', 'The result link goes to the owner when the interview time is over');
    }
    const policy = await this.pricingService.current();
    const linkExpiresAt = new Date(interview.slotEndsAt.getTime() + policy.interviewResultCloseHours * 60 * 60 * 1000);
    if (linkExpiresAt.getTime() <= now.getTime()) {
      throw codedError(HttpStatus.CONFLICT, 'RESULT_WINDOW_CLOSED', 'The owner\'s result window has closed; record the result with the owner instead');
    }
    // A "do not call" or "wrong number" block on the business: nothing would go out, so say so.
    if (await this.messagingService.messagingBlocked('business', interview.businessId, 'interview_result_request')) {
      throw codedError(HttpStatus.CONFLICT, 'OWNER_MESSAGES_BLOCKED', 'The owner\'s number has a do-not-call or wrong-number block: no message was sent');
    }
    const windowMs = RESULT_LINK_RESEND_MINUTES * 60 * 1000;
    const prepared = await this.auditService.prepare();
    // One resend per window per interview: the check and the audit row share one advisory lock.
    const last = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`interview-result-resend:${interview.id}`}))`);
      const previous = await tx.auditLog.findFirst({
        where: { action: RESULT_LINK_RESENT_ACTION, entityType: 'Interview', entityCode: interview.code, createdAt: { gt: new Date(now.getTime() - windowMs) } },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
      if (previous) return previous.createdAt;
      await this.auditService.log({
        actorId: actor.id, action: RESULT_LINK_RESENT_ACTION, entityType: 'Interview', entityCode: interview.code,
        city: interview.business.city,
        after: { template: 'interview_result_request', linkExpiresAt: linkExpiresAt.toISOString() },
        reason: 'Owner result link sent again by staff',
      }, tx, prepared);
      return null;
    });
    if (last) {
      const nextAllowedAt = new Date(last.getTime() + windowMs);
      throw codedError(HttpStatus.TOO_MANY_REQUESTS, 'RESEND_TOO_SOON', `The result link was sent less than ${RESULT_LINK_RESEND_MINUTES} minutes ago`, { nextAllowedAt: nextAllowedAt.toISOString() });
    }
    const ownerMessage = await this.sendOwnerResultLink(interview, linkExpiresAt);
    if (ownerMessage.status === 'failed') {
      throw new ServiceUnavailableException('The owner result link could not be delivered');
    }
    if (ownerMessage.status === 'blocked') {
      throw codedError(HttpStatus.CONFLICT, 'OWNER_MESSAGES_BLOCKED', 'The owner\'s number has a do-not-call or wrong-number block: no message was sent');
    }
    return {
      interviewId: interview.id,
      sent: true,
      channel: ownerMessage.channel,
      linkExpiresAt: linkExpiresAt.toISOString(),
      nextAllowedAt: new Date(now.getTime() + windowMs).toISOString(),
    };
  }

  /**
   * "Copy link" beside "Resend the result link" (23 Dec 2026): the same owner_result link, sent to nobody. Same scope and the same
   * "still waiting / window open / not blocked" checks as the resend; no resend limit (nothing is sent); audited.
   */
  async copyOwnerResultLink(interviewId: string, actor: { id: string; role: string }, now: Date = this.clock.now()) {
    const interview = await this.prisma.interview.findUnique({
      where: { id: interviewId },
      include: { business: true, jobSeeker: true, vacancy: true },
    });
    if (!interview) throw new NotFoundException('Interview not found');
    await this.assertCanResendResultLink(interview, actor);
    if (interview.status !== 'confirmed' || interview.resultRecordedAt || interview.result) {
      throw codedError(HttpStatus.CONFLICT, 'RESULT_NOT_AWAITED', 'This interview is no longer waiting for the owner\'s result');
    }
    if (!interview.resultRequestSentAt) {
      throw codedError(HttpStatus.CONFLICT, 'RESULT_REQUEST_NOT_SENT', 'The result link goes to the owner when the interview time is over');
    }
    const policy = await this.pricingService.current();
    const linkExpiresAt = new Date(interview.slotEndsAt.getTime() + policy.interviewResultCloseHours * 60 * 60 * 1000);
    if (linkExpiresAt.getTime() <= now.getTime()) {
      throw codedError(HttpStatus.CONFLICT, 'RESULT_WINDOW_CLOSED', 'The owner\'s result window has closed; record the result with the owner instead');
    }
    if (await this.messagingService.messagingBlocked('business', interview.businessId, 'interview_result_request')) {
      throw codedError(HttpStatus.CONFLICT, 'OWNER_MESSAGES_BLOCKED', 'The owner\'s number has a do-not-call or wrong-number block: no link was made');
    }
    const branch = interview.vacancy.branchId
      ? await this.prisma.businessBranch.findUnique({ where: { id: interview.vacancy.branchId } })
      : null;
    const contactPhone = branch?.contactPersonPhone ?? interview.business.phone;
    const token = await this.consentLinks.createInterviewActionToken(interview.id, 'owner_result', contactPhone, linkExpiresAt);
    const link = publicPageLink('interviewResult', token);
    const interviewTime = formatDateTime12IST(interview.slotStartsAt);
    await this.auditService.log({
      actorId: actor.id, action: 'interview.result_link_copied', entityType: 'Interview', entityCode: interview.code, city: interview.business.city,
      after: { linkExpiresAt: linkExpiresAt.toISOString() }, reason: 'Copy link to paste in the chat',
    });
    return { link, text: renderTemplate('interview_result_request', { link, interviewTime }), expiresAt: linkExpiresAt };
  }

  /** Who may act on this interview's result: call agents and the CEO any; a field agent his own; a Team Lead his team's; a Manager his tree's (else 404). */
  async assertCanResendResultLink(
    interview: { id: string; proposedByStaffId: string; business: { accountAgentId: string | null; leadCreatedByStaffId: string | null } },
    actor: { id: string; role: string },
  ) {
    switch (actor.role) {
      case 'ceo':
      case 'call_agent':
        return;
      case 'field_agent':
        if (interview.business.accountAgentId === actor.id || interview.proposedByStaffId === actor.id) return;
        throw new ForbiddenException('This interview is for another agent\'s business');
      case 'team_lead':
        if (await new OwnTeam(this.prisma).includesAny(actor.id, [interview.proposedByStaffId, interview.business.accountAgentId])) return;
        throw new ForbiddenException('This interview is not your team\'s');
      case 'manager': {
        const inTree = await this.prisma.interview.count({
          where: { AND: [{ id: interview.id }, (await managerRecordWheres(this.prisma, actor.id)).interview] },
        });
        if (inTree > 0) return;
        throw new NotFoundException('Interview not found');
      }
      default:
        throw new ForbiddenException('This staff role cannot send result links');
    }
  }

  private async sendOwnerResultRequest(
    interview: Prisma.InterviewGetPayload<{ include: { business: true; jobSeeker: true; vacancy: true } }>,
    now: Date,
    closeHours: number,
  ) {
    const claimed = await this.prisma.interview.updateMany({
      where: { id: interview.id, status: 'confirmed', resultRequestSentAt: null },
      data: { resultRequestSentAt: now, candidateCheckSentAt: now, candidateCheckAnswer: 'no_answer' },
    });
    if (claimed.count !== 1) return;
    const linkExpiresAt = new Date(interview.slotEndsAt.getTime() + closeHours * 60 * 60 * 1000);
    const [ownerMessage] = await Promise.all([
      this.sendOwnerResultLink(interview, linkExpiresAt),
      this.sendCandidateOfferCheck(interview),
    ]);
    if (ownerMessage.status === 'failed') {
      throw new ServiceUnavailableException('The owner result request could not be delivered');
    }
  }

  /** A fresh owner_result link to the result's number (branch contact or business phone), WhatsApp first. */
  private async sendOwnerResultLink(
    interview: Prisma.InterviewGetPayload<{ include: { business: true; jobSeeker: true; vacancy: true } }>,
    linkExpiresAt: Date,
  ) {
    const branch = interview.vacancy.branchId
      ? await this.prisma.businessBranch.findUnique({ where: { id: interview.vacancy.branchId } })
      : null;
    const contactPhone = branch?.contactPersonPhone ?? interview.business.phone;
    const token = await this.consentLinks.createInterviewActionToken(
      interview.id, 'owner_result', contactPhone, linkExpiresAt,
    );
    const link = publicPageLink('interviewResult', token);
    const interviewTime = formatDateTime12IST(interview.slotStartsAt);
    // WhatsApp first, SMS as backup (rev 211).
    return this.messagingService.sendPreferWhatsApp({
      template: 'interview_result_request', subjectType: 'business', subjectId: interview.businessId,
      recipientPhone: contactPhone,
      relatedType: 'interview', relatedId: interview.id, variables: { link, interviewTime },
    });
  }

  private async sendCandidateOfferCheck(
    interview: Prisma.InterviewGetPayload<{ include: { business: true; jobSeeker: true; vacancy: true } }>,
  ) {
    // 25 Nov (rev 211, B6): the shop question goes with "Did they offer you?" until one candidate
    // has said yes for this business (its first interview, or the next one when the first
    // candidate never answered); later interviews are not asked.
    const confirmedBefore = await this.prisma.interview.findFirst({
      where: { businessId: interview.businessId, id: { not: interview.id }, shopCheckAnswer: 'yes' },
      select: { id: true },
    });
    if (!confirmedBefore) {
      await this.prisma.interview.updateMany({ where: { id: interview.id, shopCheckAsked: false }, data: { shopCheckAsked: true } });
    }
    const policy = await this.pricingService.current();
    const token = await this.consentLinks.createInterviewActionToken(
      interview.id, 'candidate_check', interview.jobSeeker.phone,
      new Date(interview.slotEndsAt.getTime() + policy.interviewResultCloseHours * 60 * 60 * 1000),
    );
    const link = publicPageLink('offerCheck', token);
    // WhatsApp first, SMS as backup (rev 211).
    const message = await this.messagingService.sendPreferWhatsApp({
      template: 'candidate_offer_check', subjectType: 'job_seeker', subjectId: interview.jobSeekerId,
      relatedType: 'interview', relatedId: interview.id, variables: { link },
    });
    if (message.status === 'failed') {
      throw new ServiceUnavailableException('The candidate offer check could not be delivered');
    }
  }

  /**
   * 4 Dec 2026 (live test, FL-00070 stayed open): a recorded result closes that interview's open
   * "result due" / "result overdue" reminders (and so their bells), resolved by the system and
   * audited. Never blocks the result itself.
   */
  async closeResultReminders(interviewId: string, result: string | null): Promise<number> {
    try {
      const open = await this.prisma.reviewFlag.findMany({
        where: { kind: { in: [...RESULT_REMINDER_FLAG_KINDS] }, subjectType: 'interview', subjectId: interviewId, status: 'open' },
        select: { id: true },
      });
      const label = result ? RESULT_LABELS[result] ?? result.replace(/_/g, ' ') : null;
      const resolution = label ? `The interview result was recorded (${label})` : 'The interview result was recorded';
      for (const flag of open ?? []) await this.reviewFlags.resolveAutomatically(flag.id, resolution);
      return open?.length ?? 0;
    } catch (error) {
      this.resultReminderLogger.warn(`Closing result reminders for interview ${interviewId} failed: ${(error as Error).message}`);
      return 0;
    }
  }

  /** 12 Dec 2026: a recorded result closes the matchmaker's chase task at once (the 5-minute sweep would too). Never blocks the result. */
  private async closeResultChase(interviewId: string, now: Date): Promise<void> {
    try {
      await this.prisma.followUpTask.updateMany({
        where: { kind: INTERVIEW_RESULT_CHASE_KIND, relatedType: 'interview', relatedId: interviewId, status: 'pending' },
        data: { status: 'done', completedAt: now, answer: 'result_recorded' },
      });
    } catch (error) {
      this.resultReminderLogger.warn(`Closing the result chase of interview ${interviewId} failed: ${(error as Error).message}`);
    }
  }

  private readonly resultReminderLogger = new Logger('InterviewResultReminders');

  private async closeResultRemindersIfRecorded(interviewId: string): Promise<void> {
    try {
      const fresh = await this.prisma.interview.findUnique({ where: { id: interviewId }, select: { resultRecordedAt: true, result: true } });
      if (fresh?.resultRecordedAt) await this.closeResultReminders(interviewId, fresh.result ?? null);
    } catch (error) {
      this.resultReminderLogger.warn(`Re-checking interview ${interviewId} for a result failed: ${(error as Error).message}`);
    }
  }

  private async raiseFlagOnce(
    kind: 'interview_result_due' | 'interview_result_overdue' | 'interview_no_result' | 'interview_result_mismatch',
    subjectType: string,
    subjectId: string,
    raisedForStaffId: string | null,
    details: Record<string, unknown>,
  ) {
    const existing = await this.prisma.reviewFlag.findFirst({
      where: { kind, subjectType, subjectId }, select: { id: true },
    });
    if (existing) return false;
    await this.reviewFlags.raise({ kind, subjectType, subjectId, raisedForStaffId, details });
    return true;
  }

  private async raiseMismatchIfNeeded(interviewId: string, fallbackStaffId: string | null) {
    const interview = await this.prisma.interview.findUnique({
      where: { id: interviewId }, include: { business: true, jobSeeker: { select: { registeredByStaffId: true } } },
    });
    if (!interview) return false;
    // Item 17 (3 Dec 2026): the other direction too. The owner says "selected" but the job seeker says
    // he was not offered the job: the job seeker's agent calls him to find out before anything else.
    if (interview.result === 'selected' && interview.candidateCheckAnswer === 'offered_no') {
      return this.raiseFlagOnce(
        'interview_result_mismatch', 'interview', interview.id,
        interview.jobSeeker?.registeredByStaffId ?? interview.business.accountAgentId ?? interview.business.leadCreatedByStaffId ?? fallbackStaffId,
        { businessId: interview.businessId, interviewId: interview.id, ownerResult: 'selected', candidateAnswer: 'offered_no', callTheJobSeeker: true },
      );
    }
    if (!['not_selected', null].includes(interview.result) ||
        !['no_result', 'completed'].includes(interview.status) || interview.candidateCheckAnswer !== 'offered_yes') {
      return false;
    }
    return this.raiseFlagOnce(
      'interview_result_mismatch', 'interview', interview.id,
      interview.business.accountAgentId ?? interview.business.leadCreatedByStaffId ?? fallbackStaffId,
      { businessId: interview.businessId, interviewId: interview.id, ownerResult: interview.result ?? 'no_result', candidateAnswer: 'offered_yes' },
    );
  }

  private async applyCandidateReply(interviewId: string, accepted: boolean, callRecordId: string | null, reason: string | null) {
    const interview = await this.prisma.interview.findUnique({
      where: { id: interviewId },
      include: { business: true, jobSeeker: true, vacancy: true },
    });
    if (!interview) throw new NotFoundException('Interview not found');
    const now = this.clock.now();
    if (interview.status !== 'offered' || interview.candidateRespondedAt || now.getTime() > interview.replyDueAt.getTime()) {
      throw new BadRequestException('This interview is no longer awaiting a reply');
    }
    // 4 Dec 2026 (owner): "yes" after the slot has ended confirms nothing and sends no business details.
    // It is recorded as his reply (so no no-reply hit later), the interview waits for a new time, and his
    // agent gets a follow-up task to give one ("Change time"). A yes while the slot (or the walk-in
    // window) is still open confirms as before; "no" is unchanged.
    if (accepted && now.getTime() >= interview.slotEndsAt.getTime()) return this.recordYesAfterSlot(interview, callRecordId, now);
    if (accepted) await this.assertTermsCurrent(interview.jobSeekerId);
    // M10 (rev 178): a suspended business interviews no one, replacements included.
    if (accepted && isBusinessSuspended(interview.business, now)) throw new BadRequestException(BUSINESS_SUSPENDED_MESSAGE);
    const status = accepted ? 'confirmed' : 'declined';
    const changed = await this.prisma.$transaction(async (tx) => {
      const update = await tx.interview.updateMany({
        where: { id: interview.id, status: 'offered', candidateRespondedAt: null },
        data: {
          status,
          candidateRespondedAt: now,
          callRecordId,
        },
      });
      if (update.count !== 1) throw new BadRequestException('This interview is no longer awaiting a reply');
      await recordStatusChange(tx, {
        subjectType: 'interview', subjectId: interview.id, fromStatus: 'offered', toStatus: status,
        changedByStaffId: null, reason: reason ?? undefined, changedAt: now,
      });
      return true;
    });
    const belowGuaranteeFloor = changed && !accepted
      ? await this.offerIsBelowGuaranteeFloor(interview)
      : false;
    if (changed && !accepted && !belowGuaranteeFloor) {
      await this.jobSeekerService.recordHit(interview.jobSeekerId, 'offer_declined', reason ?? undefined, 'system', undefined, {
        interviewId: interview.id, callRecordId: callRecordId ?? undefined,
      });
    }
    if (accepted && interview.agentAttendanceRequired) {
      await this.businessVerification.createInterviewAttendanceAssignment(
        interview.businessId,
        interview.id,
        interview.proposedByStaffId,
      );
    }
    if (accepted) await this.sendConfirmationDetails(interview, now);
    if (!accepted) return { id: interview.id, status };
    const branch = interview.vacancy.branchId
      ? await this.prisma.businessBranch.findUnique({ where: { id: interview.vacancy.branchId } })
      : null;
    // Only now, after he said yes, does he get the business name and address (P03b). Switch pay_before_interview: not before he
    // paid the Rs 400 (or the full Rs 499); the page gets the time and a line saying when the shop's details follow.
    if (await this.payGates?.detailsHeld(interview)) {
      return {
        id: interview.id,
        status,
        detailsHeld: true,
        booked: {
          businessName: DETAILS_HELD_PAGE_TEXT, address: '', area: '',
          slotStartsAt: interview.slotStartsAt, slotEndsAt: interview.slotEndsAt, contactPerson: '',
        },
      };
    }
    return {
      id: interview.id,
      status,
      booked: {
        businessName: interview.business.name,
        ...addressWithoutArea(interview.business.address, interview.vacancy.locality ?? interview.business.locality),
        slotStartsAt: interview.slotStartsAt,
        slotEndsAt: interview.slotEndsAt,
        contactPerson: branch?.contactPersonName || interview.business.additionalContactName || interview.business.ownerName || '',
      },
    };
  }

  /** A "yes" after the slot ended: recorded, nothing confirmed, a task for his agent to give a new time. */
  private async recordYesAfterSlot(
    interview: Prisma.InterviewGetPayload<{ include: { business: true; jobSeeker: true; vacancy: true } }>,
    callRecordId: string | null,
    now: Date,
  ) {
    const saved = await this.prisma.interview.updateMany({
      where: { id: interview.id, status: 'offered', candidateRespondedAt: null },
      data: { candidateRespondedAt: now, needsNewTimeAt: now, callRecordId },
    });
    if (saved.count !== 1) throw new BadRequestException('This interview is no longer awaiting a reply');
    const task = await openTimeChangeTask(this.prisma, this.idService, {
      interviewId: interview.id,
      subjectType: 'job_seeker',
      subjectId: interview.jobSeekerId,
      assignedStaffId: agentForJobSeeker(interview.jobSeeker, interview.proposedByStaffId),
      note: 'He said yes after the interview time had passed. Give him a new time (Change time).',
      now,
    });
    await this.auditService.log({
      actorId: 'system',
      action: 'interview.yes_after_slot',
      entityType: 'Interview',
      entityCode: interview.code,
      city: interview.business.city,
      before: { status: 'offered', candidateRespondedAt: null, needsNewTimeAt: null },
      after: { status: 'offered', candidateRespondedAt: now.toISOString(), needsNewTimeAt: now.toISOString(), followUpTaskCode: task.code },
      changedFields: ['candidateRespondedAt', 'needsNewTimeAt'],
      reason: 'The job seeker said yes after the interview time had passed: no hit, waiting for a new time',
    });
    return { id: interview.id, status: 'offered', timePassed: true as const };
  }

  /**
   * "Cancel interview" → "The job seeker doesn't want it" (4 Dec 2026): not a cancel but his "no" to
   * the offer — the declined path, a hit under AGENTS.md §6 (not when the offer was below his
   * guaranteed salary floor, as on the link). Recorded by staff for an offered or booked interview.
   */
  async declineForJobSeekerByStaff(interviewId: string, actorId: string, note: string | null) {
    const interview = await this.prisma.interview.findUnique({
      where: { id: interviewId }, include: { business: true, jobSeeker: true, vacancy: true },
    });
    if (!interview) throw new NotFoundException('Interview not found');
    const now = this.clock.now();
    const changed = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Interview" WHERE "id" = ${interview.id} FOR UPDATE`);
      const update = await tx.interview.updateMany({
        where: { id: interview.id, status: { in: ['offered', 'confirmed'] }, resultRecordedAt: null },
        data: { status: 'declined', candidateRespondedAt: interview.candidateRespondedAt ?? now, cancelledByStaffId: actorId, cancelNote: note },
      });
      if (update.count !== 1) return false;
      await recordStatusChange(tx, {
        subjectType: 'interview', subjectId: interview.id, fromStatus: interview.status, toStatus: 'declined',
        changedByStaffId: actorId, reason: 'The job seeker does not want it (recorded by staff)', changedAt: now,
      });
      await tx.visitAssignment.updateMany({
        where: { purpose: 'interview_attendance', relatedType: 'interview', relatedId: interview.id, status: { in: ['pending', 'assigned'] } },
        data: { status: 'cancelled' },
      });
      await closeTimeChangeTasks(tx, interview.id, 'declined', now);
      return true;
    });
    if (!changed) throw new BadRequestException('This interview is no longer offered or booked');
    const belowGuaranteeFloor = await this.offerIsBelowGuaranteeFloor(interview);
    if (!belowGuaranteeFloor) {
      await this.jobSeekerService.recordHit(interview.jobSeekerId, 'offer_declined', note ?? undefined, 'system', undefined, { interviewId: interview.id });
    }
    await this.auditService.log({
      actorId,
      action: 'interview.declined_by_staff',
      entityType: 'Interview',
      entityCode: interview.code,
      city: interview.business.city,
      before: { status: interview.status },
      after: { status: 'declined', hit: !belowGuaranteeFloor },
      changedFields: ['status'],
      reason: note ? `The job seeker does not want it: ${note}` : 'The job seeker does not want it',
    });
    return { interview, hit: !belowGuaranteeFloor };
  }

  private async offerIsBelowGuaranteeFloor(interview: {
    vacancy: { salaryMinPaise: number | null; salaryMaxPaise: number | null; salaryPeriod: string | null };
    jobSeeker: { guaranteeFloorPaise: number | null; minSalary: number; salaryPeriod: string | null };
  }): Promise<boolean> {
    const { salaryMinPaise, salaryMaxPaise, salaryPeriod } = interview.vacancy;
    if (salaryMinPaise === null) return false;
    const policy = await this.pricingService.current();
    const salaryAmount = salaryMaxPaise ?? salaryMinPaise;
    const monthlyOffer = salaryPeriod === 'daily'
      ? salaryAmount * policy.salaryDaysPerMonth
      : salaryAmount;
    const floor = interview.jobSeeker.guaranteeFloorPaise ?? (
      interview.jobSeeker.salaryPeriod === 'daily'
        ? interview.jobSeeker.minSalary * policy.salaryDaysPerMonth
        : interview.jobSeeker.minSalary
    );
    return monthlyOffer < floor;
  }

  /** First interview with this business, "No documents", or a rejection-pattern flag → the field agent attends. */
  async requiresAttendance(business: { id: string; documentsStatus: string | null }) {
    if (business.documentsStatus === 'no_documents') return true;
    const [previousInterview, openFlag] = await Promise.all([
      this.prisma.interview.count({ where: { businessId: business.id } }),
      this.prisma.reviewFlag.findFirst({
        where: {
          subjectType: 'business', subjectId: business.id, status: 'open',
          kind: { in: ['business_many_rejections', 'business_stopped_after_interviews', 'interview_no_result'] },
        },
        select: { id: true },
      }),
    ]);
    return previousInterview === 0 || Boolean(openFlag);
  }

  private async sendConfirmationDetails(
    interview: Prisma.InterviewGetPayload<{ include: { business: true; jobSeeker: true; vacancy: true } }>,
    now: Date,
  ) {
    const time = formatDateTime12IST(interview.slotStartsAt);
    const branch = interview.vacancy.branchId
      ? await this.prisma.businessBranch.findUnique({ where: { id: interview.vacancy.branchId } })
      : null;
    const contactPerson = branch?.contactPersonName || interview.business.additionalContactName || interview.business.ownerName || '';
    // 5 Dec 2026: a retry (processUnsentConfirmationDetails) sends only the side not reached yet.
    const reached = await this.confirmationMessagesReached(interview.id);
    // 22 Dec 2026 (switch pay_before_interview): the business name, address and contact person go to the job seeker only after he
    // paid the Rs 400 (or the full Rs 499). Until then his message is HELD (not sent, businessDetailsSentAt stays empty, no failure
    // is counted) and the sweep sends it by itself once he has paid. An interview booked before the switch was turned on is not held.
    const held = !reached.has('interview_booked') && Boolean(await this.payGates?.detailsHeld(interview));
    // WhatsApp first, SMS as backup (rev 211).
    const candidateMessage = reached.has('interview_booked') || held ? { status: 'sent' } : await this.messagingService.sendPreferWhatsApp({
      template: 'interview_booked', subjectType: 'job_seeker', subjectId: interview.jobSeekerId,
      relatedType: 'interview', relatedId: interview.id,
      variables: {
        businessName: interview.business.name,
        ...messageAddressAndArea(interview.business.address, interview.vacancy.locality ?? interview.business.locality),
        interviewTime: time,
        contactPerson,
      },
    });
    // Item 30 (3 Dec 2026): a Laboura address that works until the end of the interview day (each open
    // makes a fresh 5-minute photo link), not a photo link that died 5 minutes after sending.
    const photoLink = interview.jobSeeker.photoStoragePath && this.photoStorage ? candidatePhotoLink(interview.id, interview.slotStartsAt, now) : '';
    const ownerMessage = reached.has('interview_candidate_for_owner') ? { status: 'sent' } : await this.messagingService.sendPreferWhatsApp({
      template: 'interview_candidate_for_owner', subjectType: 'business', subjectId: interview.businessId,
      ...(branch ? { recipientPhone: branch.contactPersonPhone } : {}),
      relatedType: 'interview', relatedId: interview.id,
      variables: { firstName: interview.jobSeeker.name.trim().split(/\s+/)[0], photoLink: photoLink || 'not available yet.', interviewTime: time },
    });
    if ([candidateMessage, ownerMessage].some((message) => message.status === 'failed')) {
      throw new ServiceUnavailableException('Interview confirmation details could not be delivered');
    }
    if (held) return;
    await this.prisma.interview.update({ where: { id: interview.id }, data: { businessDetailsSentAt: now } });
  }

  /** The confirmation messages of this interview that already went out (sent, delivered or read). */
  private async confirmationMessagesReached(interviewId: string): Promise<Set<string>> {
    const rows = await this.prisma.messageLog.findMany({
      where: { relatedType: 'interview', relatedId: interviewId, template: { in: [...CONFIRMATION_TEMPLATES] }, status: { in: ['sent', 'delivered', 'read'] } },
      select: { template: true },
    });
    return new Set(rows.map((row) => row.template));
  }

  /**
   * 5 Dec 2026 (Codex on #281): he said yes, the interview is confirmed, but the business details
   * (WhatsApp, SMS backup) failed to go out — the yes stands and nothing retried it. The interview
   * reply sweep tries again, only the side not reached yet, while the interview is still ahead and
   * at most CONFIRMATION_DETAILS_MAX_TRIES times per message. Until then the app shows
   * "Accepted — interview details coming".
   */
  async processUnsentConfirmationDetails(now = this.clock.now()) {
    const due = await this.prisma.interview.findMany({
      where: { status: 'confirmed', businessDetailsSentAt: null, candidateRespondedAt: { not: null }, needsNewTimeAt: null, slotEndsAt: { gt: now } },
      include: { business: true, jobSeeker: true, vacancy: true },
      orderBy: { slotStartsAt: 'asc' },
      // Interviews whose details are held until the job seeker pays (pay_before_interview) must not crowd the others out.
      take: 200,
    });
    let sent = 0;
    let failed = 0;
    let gaveUp = 0;
    let tried = 0;
    for (const interview of due) {
      if (tried >= 50) break;
      // Held for payment: nothing to send unless the owner's own message still has to go (it is not held).
      if (await this.payGates?.detailsHeld(interview) && (await this.confirmationMessagesReached(interview.id)).has('interview_candidate_for_owner')) continue;
      tried += 1;
      const failures = await this.prisma.messageLog.count({
        where: { relatedType: 'interview', relatedId: interview.id, template: { in: [...CONFIRMATION_TEMPLATES] }, status: 'failed' },
      });
      if (failures >= CONFIRMATION_DETAILS_MAX_TRIES * CONFIRMATION_TEMPLATES.length) {
        gaveUp += 1;
        continue;
      }
      try {
        await this.sendConfirmationDetails(interview, now);
        sent += 1;
      } catch {
        failed += 1;
      }
    }
    return { sent, failed, gaveUp };
  }

  /**
   * Item 30: the owner opens the candidate's photo from the interview message. The signed address is
   * for that interview and that day only; a cancelled interview or a missing photo opens nothing.
   * Answers a fresh 5-minute photo link to go to.
   */
  async candidatePhotoUrl(interviewId: string, token: unknown): Promise<string | null> {
    const now = this.clock.now();
    if (!isValidCandidatePhotoToken(interviewId, token, now) || !this.photoStorage) return null;
    const interview = await this.prisma.interview.findUnique({ where: { id: interviewId }, select: { status: true, jobSeeker: { select: { photoStoragePath: true } } } });
    if (!interview || ['cancelled', 'declined', 'no_reply', 'rescheduled'].includes(interview.status) || !interview.jobSeeker.photoStoragePath) return null;
    return this.photoStorage.signedUrl(interview.jobSeeker.photoStoragePath, CANDIDATE_PHOTO_LINK_TTL_SECONDS);
  }

  private async findMatchingCandidate(vacancyId: string, jobSeekerId: string) {
    const firstPage = await this.matchingService.match(vacancyId, { page: 1, allowPaidNotFieldChecked: true });
    const pageCount = Math.ceil(firstPage.total / firstPage.pageSize);
    for (let page = 1; page <= pageCount; page += 1) {
      const result = page === 1 ? firstPage : await this.matchingService.match(vacancyId, { page, allowPaidNotFieldChecked: true });
      const index = result.matches.findIndex((row) => row.jobSeekerId === jobSeekerId);
      if (index >= 0) {
        const match = result.matches[index] as MatchForBooking;
        return { ...match, rank: (page - 1) * result.pageSize + index + 1 };
      }
    }
    return null;
  }

  private async cancelFailedOffer(interviewId: string, actorId: string, now: Date) {
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.interview.update({
        where: { id: interviewId },
        data: { status: 'cancelled', cancelReason: 'offer_delivery_failed' },
      });
      await recordStatusChange(tx, {
        subjectType: 'interview',
        subjectId: interviewId,
        fromStatus: 'offered',
        toStatus: 'cancelled',
        changedByStaffId: actorId,
        reason: updated.cancelReason,
        changedAt: now,
      });
    });
  }
}

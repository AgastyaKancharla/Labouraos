import { BadRequestException, ForbiddenException, HttpStatus, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';
import { AuditService } from '../../common/audit/audit.service';
import { codedError } from '../../common/http/coded-error';
import { OwnTeam, businessOwners } from '../../common/rbac/own-team';
import { managerRecordWheres } from '../../common/rbac/manager-scope';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { resultChaseFrom } from './interview-result-chase';
import { publicPageLink } from '../../common/public-pages';
import { PricingService } from '../pricing/pricing.service';
import { PHONE_INTERVIEW_END, PHONE_INTERVIEW_START } from '../field-selling/in-person-window';
import { ConsentClock } from '../consent/consent-clock';
import { ConsentLinkService } from '../consent/consent-link.service';
import { MessagingService } from '../message/messaging.service';
import { CustomerNotificationHooks } from '../customer-notification/customer-notification-hooks.service';
import { TELEPHONY_PROVIDER, TelephonyProvider } from '../telephony/telephony.interface';
import { BUSINESS_SUSPENDED_MESSAGE, isBusinessSuspended } from '../business/business-candidate-access';
import { InterviewService, interviewOfferVariables } from './interview.service';
import {
  AGENT_RESCHEDULE_LIMIT,
  AGENT_ROLES,
  CANCEL_REASONS,
  CancelReason,
  changeBlockedReason,
  INTERVIEW_CHANGE_ROLES,
  JOB_SEEKER_DECLINES,
  BUSINESS_SIDE_CANCEL_REASONS,
  RESCHEDULE_ASKED_BY,
  RESCHEDULE_LIMIT_MESSAGE,
  RESCHEDULE_REASON_MAX,
  RESCHEDULE_TYPES,
  RescheduleAskedBy,
  RescheduleType,
  rescheduleSlot,
} from './interview-change';
import { closeTimeChangeTasks } from './interview-change-task';

type Actor = { id: string; role: string };
type LoadedInterview = Prisma.InterviewGetPayload<{ include: { business: true; jobSeeker: true; vacancy: { include: { business: true } } } }>;

const CLOSED_VACANCY = ['closed', 'filled', 'cancelled'];

/**
 * "Change time" and "Cancel interview" (owner request, 4 Dec 2026). Who may: the field agent on
 * his own businesses, any call agent, a Team Lead on his own team's interviews, a Manager in his
 * tree, the CEO — enforced here, never by hiding a button. Only an offered or booked interview
 * with no result whose slot is not over (or that waits for a new time) changes. A new time
 * replaces the interview with a new offer the job seeker accepts again; the old one becomes
 * `rescheduled`, which is never a hit, a no-show or a decline. Rules: docs/api/phase-15.md.
 */
@Injectable()
export class InterviewChangeService {
  private readonly logger = new Logger(InterviewChangeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ids: IdService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
    private readonly clock: ConsentClock,
    private readonly consentLinks: ConsentLinkService,
    private readonly messaging: MessagingService,
    private readonly interviews: InterviewService,
    @Optional() private readonly customerNotifications?: CustomerNotificationHooks,
    @Optional() @Inject(TELEPHONY_PROVIDER) private readonly telephony?: TelephonyProvider,
  ) {}

  private async load(interviewId: string): Promise<LoadedInterview> {
    const interview = await this.prisma.interview.findFirst({
      where: interviewId.startsWith('INT-') ? { code: interviewId } : { id: interviewId },
      include: { business: true, jobSeeker: true, vacancy: { include: { business: true } } },
    });
    if (!interview) throw new NotFoundException('Interview not found');
    return interview;
  }

  /** Server-side scope for changing or cancelling this interview (403 outside it, 404 outside a Manager's tree). */
  async assertMayChange(actor: Actor, interview: LoadedInterview): Promise<void> {
    if (!(INTERVIEW_CHANGE_ROLES as readonly string[]).includes(actor.role)) throw new ForbiddenException('This role cannot change interviews');
    if (actor.role === 'ceo' || actor.role === 'call_agent') return;
    if (actor.role === 'field_agent') {
      if (interview.business.accountAgentId !== actor.id) throw new ForbiddenException('Field agents change interviews only at their own businesses');
      return;
    }
    if (actor.role === 'team_lead') {
      const owners = [
        ...businessOwners(interview.business),
        interview.jobSeeker.registeredByStaffId,
        interview.jobSeeker.assignedStaffId,
        interview.proposedByStaffId,
      ];
      if (!(await new OwnTeam(this.prisma).includesAny(actor.id, owners))) throw new ForbiddenException('This interview is outside your team');
      return;
    }
    // Manager: his tree's interviews and those with no owner yet (AGENTS.md §7); another tree's is 404.
    const wheres = await managerRecordWheres(this.prisma, actor.id);
    const mine = await this.prisma.interview.count({ where: { AND: [{ id: interview.id }, wheres.interview] } });
    if (!mine) throw new NotFoundException('Interview not found');
  }

  private assertChangeable(interview: LoadedInterview, now: Date) {
    const blocked = changeBlockedReason(interview, now);
    if (blocked) throw codedError(HttpStatus.CONFLICT, 'INTERVIEW_NOT_CHANGEABLE', blocked);
  }

  /** What the screens need to show the buttons (the server still checks everything on the write). */
  async options(actor: Actor, interviewId: string) {
    const interview = await this.load(interviewId);
    await this.assertMayChange(actor, interview);
    const now = this.clock.now();
    const blocked = changeBlockedReason(interview, now);
    const policy = await this.pricing.current();
    return {
      interviewId: interview.id,
      code: interview.code,
      canChange: blocked === null,
      blockedReason: blocked,
      rescheduleCount: interview.rescheduleCount,
      agentLimit: AGENT_RESCHEDULE_LIMIT,
      needsSenior: AGENT_ROLES.includes(actor.role) && interview.rescheduleCount >= AGENT_RESCHEDULE_LIMIT,
      types: RESCHEDULE_TYPES.filter((type) => type !== 'phone' || Boolean(this.telephony?.supportsThreeWayCalls?.())),
      askedBy: RESCHEDULE_ASKED_BY,
      cancelReasons: CANCEL_REASONS,
      walkInStart: policy.walkInStart,
      walkInEnd: policy.walkInEnd,
      // Phone interview hours (their own rule since 5 Dec 2026; the field keeps the old names).
      callingHoursStart: PHONE_INTERVIEW_START,
      callingHoursEnd: PHONE_INTERVIEW_END,
      currentType: interview.interviewType,
      slotStartsAt: interview.slotStartsAt,
      slotEndsAt: interview.slotEndsAt,
      needsNewTime: Boolean(interview.needsNewTimeAt),
    };
  }

  // ------------------------------------------------------------- Change time

  async reschedule(actor: Actor, interviewId: string, body: { date?: unknown; time?: unknown; type?: unknown; askedBy?: unknown; reason?: unknown }) {
    const type = (typeof body?.type === 'string' ? body.type : '') as RescheduleType;
    if (!(RESCHEDULE_TYPES as readonly string[]).includes(type)) throw new BadRequestException(`type must be one of ${RESCHEDULE_TYPES.join(', ')}`);
    const askedBy = (typeof body.askedBy === 'string' ? body.askedBy : '') as RescheduleAskedBy;
    if (!(RESCHEDULE_ASKED_BY as readonly string[]).includes(askedBy)) throw new BadRequestException(`askedBy must be one of ${RESCHEDULE_ASKED_BY.join(', ')}`);
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!reason) throw new BadRequestException('Write why the time is changing');
    if (reason.length > RESCHEDULE_REASON_MAX) throw new BadRequestException(`Keep the reason under ${RESCHEDULE_REASON_MAX} characters`);

    const interview = await this.load(interviewId);
    await this.assertMayChange(actor, interview);
    const now = this.clock.now();
    this.assertChangeable(interview, now);
    if (AGENT_ROLES.includes(actor.role) && interview.rescheduleCount >= AGENT_RESCHEDULE_LIMIT) {
      throw codedError(HttpStatus.FORBIDDEN, 'RESCHEDULE_LIMIT', RESCHEDULE_LIMIT_MESSAGE);
    }
    if (isBusinessSuspended(interview.business, now)) throw new BadRequestException(BUSINESS_SUSPENDED_MESSAGE);
    if (CLOSED_VACANCY.includes(interview.vacancy.status)) throw new BadRequestException('This vacancy is closed: cancel the interview instead');
    if (type === 'phone' && !this.telephony?.supportsThreeWayCalls?.()) {
      throw new BadRequestException('Phone interviews need 3-way calls from the calling company, which are not switched on yet');
    }
    const policy = await this.pricing.current();
    const { startsAt, endsAt } = rescheduleSlot({ date: body.date, time: body.time, type }, policy, now);
    if (startsAt.getTime() === interview.slotStartsAt.getTime() && type === (interview.interviewType ?? type)) {
      throw new BadRequestException('Pick a different time');
    }
    const replyDueAt = new Date(now.getTime() + policy.offerReplyHours * 60 * 60 * 1000);
    // 12 Dec 2026: chase from the next morning, same helper as booking.
    const resultDueAt = resultChaseFrom(endsAt);
    const code = await this.ids.generateCode('interview');

    // One transaction, the old interview locked first: it changes only if still offered or booked with no result.
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Interview" WHERE "id" = ${interview.id} FOR UPDATE`);
      const current = await tx.interview.findUnique({ where: { id: interview.id } });
      if (!current) throw new NotFoundException('Interview not found');
      const blocked = changeBlockedReason(current, now);
      if (blocked) throw codedError(HttpStatus.CONFLICT, 'INTERVIEW_NOT_CHANGEABLE', blocked);
      if (AGENT_ROLES.includes(actor.role) && current.rescheduleCount >= AGENT_RESCHEDULE_LIMIT) {
        throw codedError(HttpStatus.FORBIDDEN, 'RESCHEDULE_LIMIT', RESCHEDULE_LIMIT_MESSAGE);
      }
      const slot = await tx.vacancyInterviewSlot.create({
        data: { vacancyId: current.vacancyId, startsAt, endsAt, capacity: 1 },
      });
      const moved = await tx.interview.updateMany({
        where: { id: current.id, status: current.status, resultRecordedAt: null },
        data: {
          status: 'rescheduled',
          rescheduleAskedBy: askedBy,
          rescheduleReason: reason,
          rescheduledAt: now,
          rescheduledByStaffId: actor.id,
        },
      });
      if (moved.count !== 1) throw codedError(HttpStatus.CONFLICT, 'INTERVIEW_NOT_CHANGEABLE', 'This interview changed meanwhile. Open it again.');
      const next = await tx.interview.create({
        data: {
          code,
          vacancyId: current.vacancyId,
          businessId: current.businessId,
          jobSeekerId: current.jobSeekerId,
          vacancyInterviewSlotId: slot.id,
          slotStartsAt: startsAt,
          slotEndsAt: endsAt,
          // The agent who booked it keeps it on his lists; who changed it is on the old interview.
          proposedByStaffId: current.proposedByStaffId,
          proposedAt: now,
          suitabilitySnapshot: current.suitabilitySnapshot as Prisma.InputJsonValue,
          status: 'offered',
          offerSentAt: now,
          replyDueAt,
          resultDueAt,
          // "The field agent attends the first interview with a new business" carries over.
          agentAttendanceRequired: current.agentAttendanceRequired,
          agentWillAttend: current.agentWillAttend,
          interviewType: type,
          rescheduledFromId: current.id,
          rescheduleCount: current.rescheduleCount + 1,
        },
      });
      await recordStatusChange(tx, {
        subjectType: 'interview', subjectId: current.id, fromStatus: current.status, toStatus: 'rescheduled',
        changedByStaffId: actor.id, reason: `New time: ${next.code}`, changedAt: now,
      });
      await recordStatusChange(tx, {
        subjectType: 'interview', subjectId: next.id, fromStatus: null, toStatus: 'offered',
        changedByStaffId: actor.id, reason: `Rescheduled from ${current.code}`, changedAt: now,
      });
      // A replacement candidate stays one candidate: his row follows the interview.
      await tx.replacementCandidate.updateMany({ where: { interviewId: current.id }, data: { interviewId: next.id } });
      // The attendance visit for the old time is off; a new one comes when he accepts the new time.
      await tx.visitAssignment.updateMany({
        where: { purpose: 'interview_attendance', relatedType: 'interview', relatedId: current.id, status: { in: ['pending', 'assigned'] } },
        data: { status: 'cancelled' },
      });
      await closeTimeChangeTasks(tx, current.id, 'rescheduled', now);
      return { next, previousStatus: current.status };
    });

    // The job seeker accepts the new time through the usual offer link (48 hours, the usual hit rules).
    // Only approved templates are used (owner, 4 Dec 2026): the new time is a fresh offer
    // (interview_offer), whether or not he had accepted the old one.
    const token = await this.consentLinks.createInterviewActionToken(created.next.id, 'candidate_reply', interview.jobSeeker.phone, replyDueAt);
    const link = publicPageLink('offerReply', token);
    const both = await this.messaging.sendBoth({
      template: 'interview_offer',
      subjectType: 'job_seeker',
      subjectId: interview.jobSeekerId,
      relatedType: 'interview',
      relatedId: created.next.id,
      variables: interviewOfferVariables(interview.vacancy, type, startsAt, link),
    });
    const messages = [both.whatsapp, both.sms];
    const messageLogIds = messages.map((m) => m.id).filter((id): id is string => Boolean(id));
    await this.prisma.interview.update({ where: { id: created.next.id }, data: { offerMessageLogIds: messageLogIds } });
    const messageSent = messages.some((m) => m.status !== 'failed' && m.status !== 'blocked');

    // There is no approved template for "the time changed" to the owner: an owner already told who
    // comes and when (businessDetailsSentAt) is called by the agent, and gets the usual
    // interview_candidate_for_owner with the new time once the job seeker accepts it.
    const callOwner = Boolean(interview.businessDetailsSentAt);

    await this.audit.log({
      actorId: actor.id,
      action: 'interview.rescheduled',
      entityType: 'Interview',
      entityCode: interview.code,
      city: interview.business.city,
      before: { status: created.previousStatus, slotStartsAt: interview.slotStartsAt.toISOString(), interviewType: interview.interviewType },
      after: {
        status: 'rescheduled',
        newInterviewCode: created.next.code,
        slotStartsAt: startsAt.toISOString(),
        interviewType: type,
        askedBy,
        rescheduleCount: created.next.rescheduleCount,
        hit: false,
      },
      changedFields: ['status', 'slotStartsAt', 'interviewType', 'rescheduleAskedBy', 'rescheduleReason'],
      reason,
    });
    await this.customerNotifications?.interviewOffered(created.next.id);
    return {
      interview: {
        id: created.next.id,
        code: created.next.code,
        status: created.next.status,
        slotStartsAt: created.next.slotStartsAt,
        slotEndsAt: created.next.slotEndsAt,
        interviewType: created.next.interviewType,
        replyDueAt: created.next.replyDueAt,
        rescheduleCount: created.next.rescheduleCount,
      },
      rescheduledFrom: { id: interview.id, code: interview.code, status: 'rescheduled' },
      messageSent,
      callOwner,
      hit: false,
    };
  }

  // ------------------------------------------------------------------ Cancel

  async cancel(actor: Actor, interviewId: string, body: { reason?: unknown; note?: unknown }) {
    const reason = (typeof body?.reason === 'string' ? body.reason : '') as CancelReason;
    if (!(CANCEL_REASONS as readonly string[]).includes(reason)) throw new BadRequestException(`reason must be one of ${CANCEL_REASONS.join(', ')}`);
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, RESCHEDULE_REASON_MAX) || null : null;
    const interview = await this.load(interviewId);
    await this.assertMayChange(actor, interview);
    const now = this.clock.now();
    this.assertChangeable(interview, now);

    if (reason === JOB_SEEKER_DECLINES) {
      // Not a cancel: his "no" to the offer (a hit under §6), as the screen said before confirming.
      const declined = await this.interviews.declineForJobSeekerByStaff(interview.id, actor.id, note);
      return {
        id: interview.id, code: interview.code, status: 'declined', cancelReason: null, hit: declined.hit,
        callJobSeeker: false, callOwner: Boolean(interview.businessDetailsSentAt),
      };
    }

    return this.cancelLoaded(interview, actor.id, actor.id, reason, note, now);
  }

  /**
   * Customer app v3 (owner, 6 Dec 2026): the business owner closed the vacancy in the app, so its
   * offered or booked interviews (no result, slot not over) are cancelled the usual way: no hit,
   * he is freed, both sides told. The caller checked the vacancy is the owner's; an interview that
   * cannot change any more (its slot is over, a result is in) is left as it is (`skipped`).
   */
  async cancelForOwner(ownerAccountId: string, interviewId: string, reason: 'business_filled_elsewhere' | 'vacancy_changed') {
    const interview = await this.load(interviewId);
    const now = this.clock.now();
    if (changeBlockedReason(interview, now)) return { id: interview.id, code: interview.code, status: interview.status, skipped: true };
    try {
      return { ...(await this.cancelLoaded(interview, `customer:${ownerAccountId}`, null, reason, null, now)), skipped: false };
    } catch (error) {
      // It changed meanwhile (a result, the slot started): leave it, the agent sees it.
      if ((error as { getStatus?: () => number }).getStatus?.() === HttpStatus.CONFLICT) {
        return { id: interview.id, code: interview.code, status: interview.status, skipped: true };
      }
      throw error;
    }
  }

  /**
   * Staff closed the vacancy: its offered or booked interviews (no result, slot not over) are cancelled the usual way
   * (no hit, he is freed, both sides told). The close route already checked who may close.
   */
  async cancelForClosedVacancy(staffId: string, vacancyId: string): Promise<number> {
    const open = await this.prisma.interview.findMany({
      where: { vacancyId, status: { in: ['offered', 'confirmed'] }, resultRecordedAt: null },
      select: { id: true },
    });
    let cancelled = 0;
    for (const { id } of open) {
      // The vacancy is already closed, so nothing here may fail the request: log it and go on to the next.
      try {
        const interview = await this.load(id);
        const now = this.clock.now();
        if (changeBlockedReason(interview, now)) continue;
        await this.cancelLoaded(interview, staffId, staffId, 'vacancy_changed', 'Vacancy closed', now);
        cancelled += 1;
      } catch (error) {
        // 409: it changed meanwhile (a result, the slot started): leave it, the agent sees it.
        if ((error as { getStatus?: () => number }).getStatus?.() === HttpStatus.CONFLICT) continue;
        this.logger.error(`Vacancy ${vacancyId} closed, but cancelling interview ${id} failed`, error instanceof Error ? error.stack : String(error));
        // A step after the cancel was saved (a message, the audit entry) may be what failed: count it then.
        const after = await this.prisma.interview.findUnique({ where: { id }, select: { status: true } }).catch(() => null);
        if (after?.status === 'cancelled') cancelled += 1;
      }
    }
    return cancelled;
  }

  private async cancelLoaded(interview: LoadedInterview, auditActorId: string, staffId: string | null, reason: CancelReason, note: string | null, now: Date) {
    const changed = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Interview" WHERE "id" = ${interview.id} FOR UPDATE`);
      const current = await tx.interview.findUnique({ where: { id: interview.id } });
      if (!current) throw new NotFoundException('Interview not found');
      const blocked = changeBlockedReason(current, now);
      if (blocked) throw codedError(HttpStatus.CONFLICT, 'INTERVIEW_NOT_CHANGEABLE', blocked);
      const update = await tx.interview.updateMany({
        where: { id: current.id, status: current.status, resultRecordedAt: null },
        data: { status: 'cancelled', cancelReason: reason, cancelNote: note, cancelledAt: now, cancelledByStaffId: staffId },
      });
      if (update.count !== 1) throw codedError(HttpStatus.CONFLICT, 'INTERVIEW_NOT_CHANGEABLE', 'This interview changed meanwhile. Open it again.');
      await recordStatusChange(tx, {
        subjectType: 'interview', subjectId: current.id, fromStatus: current.status, toStatus: 'cancelled',
        changedByStaffId: staffId, reason, changedAt: now,
      });
      await tx.visitAssignment.updateMany({
        where: { purpose: 'interview_attendance', relatedType: 'interview', relatedId: current.id, status: { in: ['pending', 'assigned'] } },
        data: { status: 'cancelled' },
      });
      await closeTimeChangeTasks(tx, current.id, 'cancelled', now);
      return current.status;
    });

    // No hit, and the job seeker is free for other matches. Both sides get the app notification.
    // WhatsApp / SMS use only approved templates (owner, 4 Dec 2026): interview_cancelled says "the
    // business is not taking interviews right now", so it goes only when the business side is the
    // reason; after "booked by mistake" the agent calls him. There is no approved owner template:
    // an owner already told who comes is called by the agent.
    await this.customerNotifications?.interviewCancelled({ id: interview.id, jobSeekerId: interview.jobSeekerId, businessId: interview.businessId });
    let jobSeekerTold = false;
    if ((BUSINESS_SIDE_CANCEL_REASONS as readonly string[]).includes(reason)) {
      const sent = await this.messaging.sendPreferWhatsApp({
        template: 'interview_cancelled', subjectType: 'job_seeker', subjectId: interview.jobSeekerId,
        relatedType: 'interview', relatedId: interview.id, variables: {},
      }).catch(() => null);
      jobSeekerTold = Boolean(sent && sent.status !== 'failed' && sent.status !== 'blocked');
    }
    const callOwner = Boolean(interview.businessDetailsSentAt);
    await this.audit.log({
      actorId: auditActorId,
      action: 'interview.cancelled',
      entityType: 'Interview',
      entityCode: interview.code,
      city: interview.business.city,
      before: { status: changed },
      after: { status: 'cancelled', cancelReason: reason, hit: false },
      changedFields: ['status', 'cancelReason'],
      reason: note ? `${reason}: ${note}` : reason,
    });
    return { id: interview.id, code: interview.code, status: 'cancelled', cancelReason: reason, hit: false, callJobSeeker: !jobSeekerTold, callOwner };
  }
}

import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { formatDateTime12IST } from '../../common/time/clock12';
import { FINAL_CALL_STATUSES } from '../call/call-status';
import { ConsentClock } from '../consent/consent-clock';
import { PHONE_INTERVIEW_END, PHONE_INTERVIEW_START } from '../field-selling/in-person-window';
import { JobSeekerService } from '../job-seeker/job-seeker.service';
import { MessagingService } from '../message/messaging.service';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { istDayStartUtc } from '../telephony/call-agent-load';
import { InterviewStaffResultService } from '../vacancy/interview-staff-result.service';
import { InterviewService } from '../vacancy/interview.service';
import { deskScope } from './desk-scope';
import { BOOKING_MODES, BookingMode, HitNoticeStatus, OPINIONS } from './matchmaking.types';
import { NOT_BANNED_SEEKER, SEEKER_NOT_BANNED } from '../../common/banned/not-banned';

/** Owner, 28 Dec 2026: after a no-show he is called for 3 days, 2 or 3 times a day, then messaged. */
const ROUTINE_DAYS = 3;
const UNANSWERED_CALLS_BEFORE_MESSAGE = 2;
const DAY_MS = 86_400_000;
/** 10:00 AM IST, measured from the IST day start. */
const TEN_AM_MS = 10 * 60 * 60_000;

const hasPhone = (value: string) => /\d(?:[\s.-]?\d){7,}/.test(value);
const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

/** The buttons of the desk after the answers: book, reached, did not reach, the follow-up message, both opinions. */
@Injectable()
export class MatchActionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ConsentClock,
    private readonly reporting: ReportingScopeService,
    private readonly interviews: InterviewService,
    private readonly staffResults: InterviewStaffResultService,
    private readonly jobSeekers: JobSeekerService,
    private readonly messaging: MessagingService,
  ) {}

  async book(actor: JwtPayload, body: Record<string, unknown>) {
    const scope = await deskScope(this.prisma, this.reporting, actor);
    const mode = body.mode as BookingMode;
    if (!(BOOKING_MODES as readonly string[]).includes(mode)) throw new BadRequestException('mode must be in_person or phone');
    const startsAt = typeof body.startsAt === 'string' ? new Date(body.startsAt) : null;
    if (!startsAt || Number.isNaN(startsAt.getTime())) throw new BadRequestException('startsAt must be a date and time');
    if (mode === 'phone') {
      const minutes = (startsAt.getUTCHours() * 60 + startsAt.getUTCMinutes() + 330) % (24 * 60);
      if (minutes < minutesOf(PHONE_INTERVIEW_START) || minutes > minutesOf(PHONE_INTERVIEW_END)) {
        throw new BadRequestException('A phone interview is between 9:00 AM and 9:00 PM');
      }
    }
    const vacancyId = typeof body.vacancyId === 'string' ? body.vacancyId : '';
    const jobSeekerId = typeof body.jobSeekerId === 'string' ? body.jobSeekerId : '';
    const [vacancy, seeker] = await Promise.all([
      this.prisma.vacancy.findFirst({ where: { AND: [scope.vacancy, { id: vacancyId }] }, select: { id: true } }),
      this.prisma.jobSeeker.findFirst({ where: { AND: [scope.seeker, NOT_BANNED_SEEKER, { id: jobSeekerId }] }, select: { id: true } }),
    ]);
    if (!vacancy) throw new NotFoundException('Vacancy not found');
    if (!seeker) throw new NotFoundException('Job seeker not found');
    const interview = await this.interviews.book({
      vacancyId,
      jobSeekerId,
      slotAt: startsAt,
      interviewType: mode === 'phone' ? 'phone' : 'at_shop',
      unpaidBookingReason: typeof body.unpaidBookingReason === 'string' ? body.unpaidBookingReason : undefined,
      acknowledgeNotFieldChecked: body.acknowledgeNotFieldChecked === true,
      onBehalfOfStaffId: typeof body.onBehalfOfStaffId === 'string' && body.onBehalfOfStaffId ? body.onBehalfOfStaffId : undefined,
    }, actor.sub);
    return { id: interview.id, code: interview.code, status: interview.status, startsAt: interview.slotStartsAt, mode };
  }

  /** He reached (told on a call): kept on the interview like the field agent's arrival mark. */
  async arrived(actor: JwtPayload, interviewId: string) {
    const interview = await this.scoped(actor, interviewId);
    const now = this.clock.now();
    if (interview.status !== 'confirmed') throw new BadRequestException('Only a confirmed interview can be marked as reached');
    if (now.getTime() < interview.slotStartsAt.getTime() - 2 * 60 * 60_000) throw new BadRequestException('It is too early to mark him as reached');
    const saved = await this.prisma.interview.updateMany({
      where: { id: interview.id, candidateArrivedAt: null },
      data: { candidateArrivedAt: now, candidateArrivedSource: 'office_call' },
    });
    if (saved.count) {
      await this.audit.log({
        actorId: actor.sub, action: 'interview.candidate_arrived', entityType: 'Interview', entityCode: interview.code,
        city: interview.business.city, after: { source: 'office_call' }, changedFields: ['candidateArrivedAt'],
      });
    }
    return { interviewId: interview.id, arrivedAt: interview.candidateArrivedAt ?? now };
  }

  /**
   * He did not come: the result (the existing staff-result rules: the agent's own answered call to the business and a note),
   * one hit, the notice, and the 3-day call routine. He STAYS in matching (owner, 28 Dec 2026). Safe to press twice.
   */
  async noShow(actor: JwtPayload, interviewId: string, body: Record<string, unknown>) {
    const interview = await this.scoped(actor, interviewId);
    const now = this.clock.now();
    if (interview.slotEndsAt.getTime() > now.getTime()) throw new BadRequestException('"Did not come" can be given once the interview time is over');
    if (!['confirmed', 'no_show'].includes(interview.status)) throw new BadRequestException('This interview is not one he could have missed');
    const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 500) : undefined;
    if (note && hasPhone(note)) throw new BadRequestException('note must not hold a phone number');
    if (interview.status === 'confirmed') {
      await this.staffResults.record(interview.id, { id: actor.sub, role: actor.role }, {
        decision: 'candidate_no_show',
        note,
        callRecordId: typeof body.callRecordId === 'string' ? body.callRecordId : undefined,
      });
    }

    const live = { reversedAt: null, supersededAt: null };
    let hit = await this.prisma.jobSeekerHit.findFirst({ where: { interviewId: interview.id, reason: 'interview_no_show', ...live } });
    const fresh = !hit;
    if (!hit) {
      await this.jobSeekers.recordHit(interview.jobSeekerId, 'interview_no_show', note, actor.sub, actor.role, { interviewId: interview.id });
      hit = await this.prisma.jobSeekerHit.findFirstOrThrow({ where: { interviewId: interview.id, reason: 'interview_no_show', ...live } });
    }
    const count = await this.prisma.jobSeekerHit.count({ where: { jobSeekerId: interview.jobSeekerId, ...live } });
    let noticeStatus = hit.noticeStatus as HitNoticeStatus | null;
    if (!noticeStatus) noticeStatus = await this.sendNotice(hit, interview, count, now);

    if (fresh) {
      const staffId = await this.routineStaff(interview.jobSeeker, actor.sub);
      const today = istDayStartUtc(now).getTime();
      for (let day = 0; day < ROUTINE_DAYS; day += 1) {
        const dueAt = day === 0 ? now : new Date(today + day * DAY_MS + TEN_AM_MS);
        await this.prisma.callTask.create({ data: { staffId, subjectType: 'job_seeker', subjectId: interview.jobSeekerId, kind: 'callback', dueAt } });
      }
    }
    return { interviewId: interview.id, hitId: hit.id, hitCount: count, noticeStatus };
  }

  /** The day's message of the 3-day routine: after 2 unanswered calls that day, once a day, until he is reached. */
  async followUpMessage(actor: JwtPayload, hitId: string) {
    const scope = await deskScope(this.prisma, this.reporting, actor);
    const hit = await this.prisma.jobSeekerHit.findFirst({
      where: { id: hitId, reversedAt: null, supersededAt: null, jobSeeker: scope.seeker },
      include: { jobSeeker: true },
    });
    if (!hit) throw new NotFoundException('Hit not found');
    const now = this.clock.now();
    const today = istDayStartUtc(now);
    if (today.getTime() - istDayStartUtc(hit.recordedAt).getTime() >= ROUTINE_DAYS * DAY_MS) throw new BadRequestException('The 3 days after this hit are over');
    const calls = await this.prisma.callRecord.findMany({
      where: { subjectType: 'job_seeker', subjectId: hit.jobSeekerId, direction: 'outbound', createdAt: { gte: hit.recordedAt } },
      select: { answered: true, providerStatus: true, createdAt: true },
    });
    if (calls.some((c) => c.answered)) throw new BadRequestException('He was reached on a call after this hit: no message is needed');
    const missed = calls.filter((c) => c.createdAt >= today && (FINAL_CALL_STATUSES as readonly string[]).includes(c.providerStatus)).length;
    if (missed < UNANSWERED_CALLS_BEFORE_MESSAGE) throw new BadRequestException(`Call him ${UNANSWERED_CALLS_BEFORE_MESSAGE} times today first`);
    const sentToday = await this.prisma.messageLog.count({
      where: {
        relatedType: 'job_seeker_hit', relatedId: hit.id, createdAt: { gte: today }, status: { in: ['sent', 'delivered', 'read'] },
        ...(hit.noticeMessageLogId ? { id: { not: hit.noticeMessageLogId } } : {}),
      },
    });
    if (sentToday) throw new BadRequestException('Today’s message has already gone');
    const count = await this.prisma.jobSeekerHit.count({ where: { jobSeekerId: hit.jobSeekerId, reversedAt: null, supersededAt: null } });
    const interview = hit.interviewId
      ? await this.prisma.interview.findUnique({ where: { id: hit.interviewId }, select: { business: { select: { name: true } } } })
      : null;
    const result = await this.sendHitTemplate(hit, hit.jobSeeker, interview?.business.name ?? null, count);
    await this.audit.log({
      actorId: actor.sub, action: 'job_seeker.hit_follow_up', entityType: 'job_seeker', entityCode: hit.jobSeeker.code,
      after: { hitId: hit.id, result: result.status }, changedFields: ['message'],
    });
    return { hitId: hit.id, status: result.status };
  }

  async opinion(actor: JwtPayload, interviewId: string, body: Record<string, unknown>) {
    const interview = await this.scoped(actor, interviewId);
    const side = body.side;
    if (side !== 'business' && side !== 'seeker') throw new BadRequestException('side must be business or seeker');
    if (!(OPINIONS as readonly string[]).includes(body.rating as string)) throw new BadRequestException('rating must be good, ok or not_good');
    const now = this.clock.now();
    if (interview.slotStartsAt.getTime() > now.getTime() || !['confirmed', 'completed', 'no_show'].includes(interview.status)) {
      throw new BadRequestException('An opinion is taken after the interview');
    }
    const ticks = body.ticks ?? [];
    if (!Array.isArray(ticks) || ticks.length > 10 || ticks.some((t) => typeof t !== 'string' || !t.trim() || t.length > 40 || hasPhone(t))) {
      throw new BadRequestException('ticks must be a list of at most 10 short words');
    }
    const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 300) : null;
    if (note && hasPhone(note)) throw new BadRequestException('note must not hold a phone number');
    const rating = body.rating as string;
    if (side === 'business') {
      await this.prisma.interview.update({
        where: { id: interview.id },
        data: { businessOpinion: rating, businessOpinionTicks: ticks as string[], businessOpinionNote: note, businessOpinionAt: now },
      });
    } else {
      await this.prisma.interview.update({
        where: { id: interview.id },
        data: { seekerOpinion: rating, seekerOpinionTicks: ticks as string[], seekerOpinionNote: note, seekerOpinionAt: now },
      });
    }
    await this.audit.log({
      actorId: actor.sub, action: 'interview.opinion_recorded', entityType: 'Interview', entityCode: interview.code,
      city: interview.business.city, after: { side, rating }, changedFields: [`${side}Opinion`],
    });
    return { interviewId: interview.id, side, rating };
  }

  // ----- helpers -----

  private async scoped(actor: JwtPayload, interviewId: string) {
    if (actor.role === 'finance' || actor.role === 'hr') throw new ForbiddenException();
    const scope = await deskScope(this.prisma, this.reporting, actor);
    const interview = await this.prisma.interview.findFirst({
      where: { AND: [scope.interview, SEEKER_NOT_BANNED, { id: interviewId }] },
      include: { business: true, jobSeeker: true },
    });
    if (!interview) throw new NotFoundException('Interview not found');
    return interview;
  }

  private async sendNotice(
    hit: { id: string; recordedAt: Date; jobSeekerId: string },
    interview: { proposedByStaffId: string; business: { name: string }; jobSeeker: { name: string; status: string; assignedStaffId: string | null; registeredByStaffId: string | null } },
    count: number,
    now: Date,
  ): Promise<HitNoticeStatus> {
    const result = await this.sendHitTemplate(hit, interview.jobSeeker, interview.business.name, count);
    const status: HitNoticeStatus = result.status === 'blocked' ? 'failed' : result.status;
    await this.prisma.jobSeekerHit.update({ where: { id: hit.id }, data: { noticeStatus: status, noticeMessageLogId: result.messageLogId, noticeAt: now } });
    return status;
  }

  private async sendHitTemplate(
    hit: { id: string; recordedAt: Date; jobSeekerId: string },
    seeker: { name: string },
    business: string | null,
    count: number,
  ) {
    // "Your account is forfeited" is said only when it really is: with automatic_hits off a third hit does not switch him off.
    const status = count >= 3
      ? (await this.prisma.jobSeeker.findUnique({ where: { id: hit.jobSeekerId }, select: { status: true } }))?.status
      : null;
    if (count >= 3 && status !== 'deactivated') return { status: 'call_task' as const, messageLogId: null };
    const hitDate = formatDateTime12IST(hit.recordedAt);
    const reason = business ? `you did not come to the interview at ${business}` : 'you did not come to the interview';
    return this.messaging.sendChatFirst({
      template: count >= 3 ? 'account_forfeited' : count === 2 ? 'hit_final_warning' : 'hit_recorded',
      subjectType: 'job_seeker',
      subjectId: hit.jobSeekerId,
      relatedType: 'job_seeker_hit',
      relatedId: hit.id,
      variables: { firstName: seeker.name.trim().split(/\s+/)[0], hitDate, reason, hitCount: String(count) },
    });
  }

  /** His call agent (assigned, else who registered him), if still an active call agent; else the person pressing. */
  private async routineStaff(seeker: { assignedStaffId: string | null; registeredByStaffId: string | null }, fallback: string) {
    for (const id of [seeker.assignedStaffId, seeker.registeredByStaffId]) {
      if (!id) continue;
      const staff = await this.prisma.staff.findUnique({ where: { id }, select: { role: true, status: true } });
      if (staff?.role === 'call_agent' && staff.status === 'active') return id;
    }
    return fallback;
  }
}

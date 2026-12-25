import { OwnTeam, teamLeadOf } from '../../common/rbac/own-team';
import { hideBannedSubjects } from '../../common/banned/banned-ids';
import { queryText } from '../../common/http/plain-query';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';
import { AuditService } from '../../common/audit/audit.service';
import { PricingService } from '../pricing/pricing.service';
import { istDateKey } from '../signup-tracker/signup-timing';
import { JoiningDateChangeService } from '../placement/joining-date-change.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { CandidateIntroductionService } from '../vacancy/candidate-introduction.service';
import { settleMutualInterest } from '../vacancy/mutual-interest-task';
import { settleShopCheck, SHOP_CHECK_TASK_KIND } from '../vacancy/shop-check-task';
import {
  ALLOWED_FOLLOW_UP_CALL_PURPOSES,
  FOLLOW_UP_ANSWERS,
  FollowUpAnswer,
  FollowUpKind,
  isRepeatBusinessKind,
  REPEAT_BUSINESS_ANSWERS,
  REPEAT_BUSINESS_CHECK_IN_DAYS,
  RepeatBusinessAnswer,
  TIME_CHANGE_ANSWERS,
  JOINING_DATE_ANSWERS,
  MUTUAL_INTEREST_ANSWERS,
  SHOP_CHECK_ANSWERS,
  MATCHMAKER_FOLLOW_UP_KINDS,
  INTERVIEW_RESULT_CHASE_KIND,
  FEE_CHASE_KIND,
  isMatchmakerChaseKind,
} from './follow-up.constants';
import { CompleteFollowUpTaskDto } from './dto/complete-follow-up-task.dto';
import { JobSeekerService } from '../job-seeker/job-seeker.service';
import { ReportingScopeService } from '../staff/reporting-scope.service';

export interface ListFollowUpTasksQuery {
  status?: string;
  kind?: string;
  assignedStaffId?: string;
}

@Injectable()
export class FollowUpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idService: IdService,
    private readonly auditService: AuditService,
    private readonly pricingService: PricingService,
    private readonly reviewFlagService: ReviewFlagService,
    private readonly candidateIntroService: CandidateIntroductionService,
    @Optional() private readonly jobSeekerService?: JobSeekerService,
    @Optional() private readonly reportingScope?: ReportingScopeService,
    @Optional() private readonly joiningDates?: JoiningDateChangeService,
  ) {}

  /** Everyone below a Team Lead or Manager in the reporting line. */
  private async peopleUnder(staffId: string): Promise<string[]> {
    if (this.reportingScope) return this.reportingScope.peopleUnder(staffId);
    const team = await this.prisma.staff.findMany({ where: { OR: [{ teamLeadId: staffId }, { reportsToId: staffId }] }, select: { id: true } });
    return team.map((m) => m.id);
  }

  /** A Team Lead's own team, the Team Lead included (the shared definition, OwnTeam). */
  private teamOf(teamLeadId: string): Promise<string[]> {
    return new OwnTeam(this.prisma).memberIds(teamLeadId);
  }

  async listTasks(
    actor: { id: string; role: string; teamLeadId?: string | null },
    query?: ListFollowUpTasksQuery,
  ) {
    const where: Prisma.FollowUpTaskWhereInput = {};

    if (query?.status) {
      where.status = queryText(query.status, 'status');
    }
    if (query?.kind) {
      where.kind = queryText(query.kind, 'kind');
    }

    if (['ceo', 'manager', 'finance'].includes(actor.role)) {
      if (query?.assignedStaffId) {
        where.assignedStaffId = queryText(query.assignedStaffId, 'assignedStaffId');
      }
    } else if (actor.role === 'team_lead') {
      const memberIds = await this.teamOf(actor.id);
      where.assignedStaffId = query?.assignedStaffId && memberIds.includes(query.assignedStaffId)
        ? query.assignedStaffId
        : { in: memberIds };
    } else if (actor.role === 'call_agent') {
      where.assignedStaffId = actor.id;
    } else if (actor.role === 'field_agent') {
      // 12 Dec 2026: a field agent also SEES (never owns) the matchmaker chase of an interview he booked or a selection at his own business.
      const watched = await this.watchedChaseWhere(actor.id);
      const mine: Prisma.FollowUpTaskWhereInput = { assignedStaffId: actor.id };
      Object.assign(where, { OR: [mine, ...(watched ? [watched] : [])] });
    } else {
      throw new ForbiddenException('Access denied');
    }

    // 23 Dec 2026: a follow-up about a banned person is not offered to anyone.
    const rows = await hideBannedSubjects(this.prisma, await this.prisma.followUpTask.findMany({
      where,
      orderBy: { dueAt: 'asc' },
      include: {
        assignedStaff: {
          select: { id: true, code: true, name: true, role: true },
        },
        answerBusiness: {
          select: { id: true, code: true, name: true },
        },
        callRecord: true,
      },
    }));
    // Only the field agent's own rows can be worked: the watched chase tasks are read-only.
    return actor.role === 'field_agent' ? rows.map((row) => ({ ...row, readOnly: row.assignedStaffId !== actor.id })) : rows;
  }

  /** The matchmaker chase tasks (result and fee) of interviews this field agent booked or businesses he is account agent of. */
  private async watchedChaseWhere(fieldAgentId: string): Promise<Prisma.FollowUpTaskWhereInput | null> {
    const [interviews, placements] = await Promise.all([
      this.prisma.interview.findMany({
        where: { OR: [{ proposedByStaffId: fieldAgentId }, { business: { accountAgentId: fieldAgentId } }], status: 'confirmed', resultRecordedAt: null },
        select: { id: true },
        take: 500,
      }),
      this.prisma.placement.findMany({
        where: { status: 'awaiting_payment', OR: [{ createdByStaffId: fieldAgentId }, { business: { accountAgentId: fieldAgentId } }] },
        select: { id: true },
        take: 500,
      }),
    ]);
    const or: Prisma.FollowUpTaskWhereInput[] = [];
    if (interviews.length) or.push({ kind: INTERVIEW_RESULT_CHASE_KIND, relatedType: 'interview', relatedId: { in: interviews.map((i) => i.id) } });
    if (placements.length) or.push({ kind: FEE_CHASE_KIND, relatedType: 'placement', relatedId: { in: placements.map((p) => p.id) } });
    return or.length ? { status: 'pending', OR: or } : null;
  }

  /**
   * The businesses this job seeker was introduced to, for the follow-up call
   * (CA04b, "Working at a business we introduced?").
   *
   * Ownership: the CEO and the agent the task is assigned to see every
   * introduction. Otherwise an agent sees only the businesses they introduced
   * themselves, and a Team Lead or Manager only those introduced by someone
   * in their reporting scope (or all of them when the task's agent is in
   * that scope). Nothing in scope → 403, so a task id is not a way in.
   */
  async getIntroducedBusinesses(taskId: string, actor: { id: string; role: string }) {
    const task = await this.prisma.followUpTask.findUnique({
      where: { id: taskId },
    });
    if (!task) {
      throw new NotFoundException(`FollowUpTask '${taskId}' not found`);
    }

    // null = every introduction; otherwise only those shown by these staff.
    let shownBy: string[] | null;
    if (actor.role === 'ceo' || task.assignedStaffId === actor.id) {
      shownBy = null;
    } else if (actor.role === 'team_lead' || actor.role === 'manager') {
      const scope = actor.role === 'team_lead'
        ? await this.teamOf(actor.id)
        : [actor.id, ...(await this.peopleUnder(actor.id))];
      shownBy = task.assignedStaffId && scope.includes(task.assignedStaffId) ? null : scope;
    } else if (actor.role === 'call_agent' || actor.role === 'field_agent') {
      shownBy = [actor.id];
    } else {
      throw new ForbiddenException('Access denied');
    }

    const introductions = await this.prisma.candidateIntroduction.findMany({
      where: {
        jobSeekerId: task.subjectId,
        ...(shownBy ? { shownByStaffId: { in: shownBy } } : {}),
      },
      select: {
        business: {
          select: { id: true, code: true, name: true, city: true, locality: true },
        },
      },
      distinct: ['businessId'],
    });
    if (shownBy && introductions.length === 0) {
      throw new ForbiddenException('This follow-up is not yours or your team’s');
    }

    return introductions.map((i) => i.business);
  }

  /**
   * Who may complete a follow-up (owner rule, Master Guide 14 Nov) — the
   * tasks each person's list shows them:
   * - a call or field agent: only follow-ups assigned to them;
   * - a Team Lead: follow-ups assigned to them or to someone in their
   *   reporting line;
   * - Managers and the CEO: any.
   * A missing task is left to completeTask (404).
   */
  async assertMayComplete(taskId: string, actor: { id: string; role: string }) {
    if (!['team_lead', 'call_agent', 'field_agent', 'manager'].includes(actor.role)) return;
    const task = await this.prisma.followUpTask.findUnique({
      where: { id: taskId },
      select: { assignedStaffId: true },
    });
    if (!task) return;
    if (actor.role === 'manager') {
      // 5 Dec (least privilege): a Manager completes only his tree's follow-ups, or nobody's; another tree's is 404.
      if (!task.assignedStaffId || task.assignedStaffId === actor.id || (await this.peopleUnder(actor.id)).includes(task.assignedStaffId)) return;
      throw new NotFoundException(`FollowUpTask '${taskId}' not found`);
    }
    if (actor.role !== 'team_lead') {
      if (task.assignedStaffId !== actor.id) {
        throw new ForbiddenException('This follow-up is assigned to someone else');
      }
      return;
    }
    const scope = await this.teamOf(actor.id);
    if (!task.assignedStaffId || !scope.includes(task.assignedStaffId)) {
      throw new ForbiddenException('This follow-up is not yours or your team’s');
    }
  }

  async completeTask(
    taskId: string,
    dto: CompleteFollowUpTaskDto,
    actorId: string,
    now = new Date(),
  ) {
    const task = await this.prisma.followUpTask.findUnique({
      where: { id: taskId },
    });
    if (!task) {
      throw new NotFoundException(`FollowUpTask '${taskId}' not found`);
    }
    if (task.status !== 'pending') {
      throw new BadRequestException(
        `Task '${task.code}' is '${task.status}' and cannot be completed`,
      );
    }

    if (isMatchmakerChaseKind(task.kind)) {
      // 12 Dec 2026: a chase closes by itself when the result is recorded or the fee is paid ("Mark chasing" keeps the note and the next call time).
      throw new BadRequestException('This chase closes by itself when the result is recorded or the fee is paid. Use "Mark chasing" to note the call.');
    }
    if (!dto.callRecordId) {
      throw new BadRequestException('callRecordId is required');
    }

    const call = await this.prisma.callRecord.findUnique({
      where: { id: dto.callRecordId },
    });
    if (!call) {
      throw new NotFoundException(`CallRecord '${dto.callRecordId}' not found`);
    }
    if (!call.answered) {
      throw new BadRequestException(
        'Follow-up task can only be completed with an answered call',
      );
    }
    if (call.subjectType !== task.subjectType || call.subjectId !== task.subjectId) {
      throw new BadRequestException('Call subject does not match task subject');
    }
    if (!ALLOWED_FOLLOW_UP_CALL_PURPOSES.includes(call.purpose as (typeof ALLOWED_FOLLOW_UP_CALL_PURPOSES)[number])) {
      throw new BadRequestException(
        `Call purpose '${call.purpose}' is not valid for completing a follow-up task`,
      );
    }

    if (task.kind === 'interview_time_change') {
      if (!(TIME_CHANGE_ANSWERS as readonly string[]).includes(dto.answer as string)) {
        throw new BadRequestException('Change the time (or cancel) on the interview itself; this task then closes. Answer no_change_needed when nothing changes.');
      }
    } else if (task.kind === 'joining_date_agree') {
      if (!(JOINING_DATE_ANSWERS as readonly string[]).includes(dto.answer as string)) {
        throw new BadRequestException(`Invalid answer '${dto.answer}' for a joining date call; use new_date_agreed once the new joining date is agreed`);
      }
      if (!task.relatedId) throw new BadRequestException('This task has no placement');
      const placement = await this.prisma.placement.findUnique({ where: { id: task.relatedId }, select: { joiningDate: true } });
      const current = placement?.joiningDate ? placement.joiningDate.toISOString().slice(0, 10) : null;
      if (typeof dto.newJoiningDate === 'string' && dto.newJoiningDate) {
        // The placement moves first (both people are told, the change is audited); a repeat of the same answer after a failed save does not move it again.
        if (dto.newJoiningDate !== current) {
          if (!this.joiningDates) throw new BadRequestException('The joining date cannot be changed here');
          await this.joiningDates.change(task.relatedId, { joiningDate: dto.newJoiningDate, reason: dto.notes?.trim() || 'Agreed with the job seeker on the call' }, actorId, { now, closeTask: false });
        }
      } else if (!current || current < istDateKey(now.getTime())) {
        // An older app sends no date: the task closes only once someone has moved the placement to a day that has not passed.
        throw new BadRequestException('Pick the new joining date that was agreed on the call');
      }
    } else if (task.kind === 'mutual_interest') {
      if (!(MUTUAL_INTEREST_ANSWERS as readonly string[]).includes(dto.answer as string)) {
        throw new BadRequestException(`Invalid answer '${dto.answer}' for a "both said Interested" call; use one of ${MUTUAL_INTEREST_ANSWERS.join(', ')}`);
      }
    } else if (task.kind === SHOP_CHECK_TASK_KIND) {
      if (!(SHOP_CHECK_ANSWERS as readonly string[]).includes(dto.answer as string)) {
        throw new BadRequestException(`Invalid answer '${dto.answer}' for a shop check call; use one of ${SHOP_CHECK_ANSWERS.join(', ')}`);
      }
      if (dto.answer === 'shop_not_ok' && !dto.notes?.trim()) throw new BadRequestException('Write why this shop is not OK');
    } else if (isRepeatBusinessKind(task.kind)) {
      if (!REPEAT_BUSINESS_ANSWERS.includes(dto.answer as RepeatBusinessAnswer)) {
        throw new BadRequestException(
          `Invalid answer '${dto.answer}' for a repeat-business call; use one of ${REPEAT_BUSINESS_ANSWERS.join(', ')}`,
        );
      }
    } else if (!FOLLOW_UP_ANSWERS.includes(dto.answer as FollowUpAnswer)) {
      throw new BadRequestException(`Invalid answer '${dto.answer}'`);
    }
    if (dto.foundOwnJob === true && (dto.answer !== 'working_elsewhere' || task.subjectType !== 'job_seeker')) {
      throw new BadRequestException("foundOwnJob can only be recorded with the answer 'working_elsewhere' on a job seeker's follow-up");
    }
    if (dto.foundOwnJob === true) {
      const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: task.subjectId }, select: { status: true, code: true } });
      if (!seeker || ['closed', 'placed', 'deactivated'].includes(seeker.status)) {
        throw new BadRequestException(`Job seeker is '${seeker?.status ?? 'missing'}' and cannot be closed as found a job on his own`);
      }
    }

    const policy = await this.pricingService.current();

    if (dto.answer === 'working_at_introduced_business') {
      if (!dto.answerBusinessId) {
        throw new BadRequestException(
          'answerBusinessId is required when answer is working_at_introduced_business',
        );
      }

      const intro = await this.prisma.candidateIntroduction.findFirst({
        where: {
          jobSeekerId: task.subjectId,
          businessId: dto.answerBusinessId,
        },
      });
      if (!intro) {
        throw new BadRequestException(
          'Business must be one of the businesses introduced to this candidate',
        );
      }

      // Check bypass
      const firstIntroDate = await this.candidateIntroService.firstIntroduction(
        dto.answerBusinessId,
        task.subjectId,
      );
      if (firstIntroDate) {
        const bypassCutoff = new Date(firstIntroDate);
        bypassCutoff.setMonth(bypassCutoff.getMonth() + policy.noBypassMonths);

        if (now.getTime() <= bypassCutoff.getTime()) {
          const paidPlacement = await this.prisma.placement.findFirst({
            where: {
              businessId: dto.answerBusinessId,
              jobSeekerId: task.subjectId,
              OR: [
                { paidAt: { not: null } },
                {
                  status: {
                    in: ['confirmed', 'active', 'completed', 'dropped_out', 'guarantee_ended'],
                  },
                },
              ],
            },
          });

          if (!paidPlacement) {
            const business = await this.prisma.business.findUnique({
              where: { id: dto.answerBusinessId },
              select: { code: true, name: true },
            });
            const lastInterview = await this.prisma.interview.findFirst({
              where: {
                businessId: dto.answerBusinessId,
                jobSeekerId: task.subjectId,
              },
              orderBy: [{ createdAt: 'desc' }],
              select: { result: true },
            });

            await this.reviewFlagService.raise({
              kind: 'bypass_suspected',
              subjectType: 'job_seeker',
              subjectId: task.subjectId,
              raisedForStaffId: actorId,
              details: {
                businessId: dto.answerBusinessId,
                businessCode: business?.code,
                businessName: business?.name,
                jobSeekerId: task.subjectId,
                introductionDate: firstIntroDate.toISOString(),
                interviewResult: lastInterview?.result ?? 'none',
                callRecordId: call.id,
              },
            });
          }
        }
      }
    }

    if (task.kind === 'exit_call' && task.relatedType === 'replacement_claim' && task.relatedId) {
      await this.prisma.replacementClaim.update({
        where: { id: task.relatedId },
        data: { exitCallRecordId: call.id },
      });
    }

    const updated = await this.prisma.followUpTask.update({
      where: { id: task.id },
      data: {
        status: 'done',
        completedAt: now,
        callRecordId: call.id,
        answer: dto.answer,
        answerBusinessId: dto.answer === 'working_at_introduced_business' ? dto.answerBusinessId : null,
        notes: dto.notes ?? null,
      },
    });
    // Laboura app: the pair is booked, or closed when they are not going ahead.
    if (task.kind === 'mutual_interest') await settleMutualInterest(this.prisma, task.id, dto.answer);
    if (task.kind === SHOP_CHECK_TASK_KIND) await settleShopCheck(this.prisma, task.subjectId, dto.answer, actorId, now);

    await this.auditService.log({
      actorId,
      action: 'follow_up_task.completed',
      entityType: 'follow_up_task',
      entityCode: updated.code,
      after: {
        id: updated.id,
        code: updated.code,
        status: updated.status,
        answer: updated.answer,
        answerBusinessId: updated.answerBusinessId,
        callRecordId: updated.callRecordId,
      },
    });

    // "Working elsewhere" from a job seeker: offer to record that he found a job on his
    // own (Master Guide, decided 9 Nov: profile closed, no refund), or record it now.
    let foundOwnJobRecorded = false;
    let offerFoundOwnJob = false;
    if (dto.answer === 'working_elsewhere' && task.subjectType === 'job_seeker') {
      if (dto.foundOwnJob === true) {
        if (!this.jobSeekerService) throw new Error('JobSeekerService is not available');
        await this.jobSeekerService.recordFoundOwnJob(task.subjectId, actorId, {
          reason: dto.notes?.trim() || `Follow-up ${updated.code}: working elsewhere, found a job on his own`,
          callRecordId: call.id,
          followUpTaskId: updated.id,
        });
        foundOwnJobRecorded = true;
      } else {
        const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: task.subjectId }, select: { status: true } });
        offerFoundOwnJob = Boolean(seeker && !['closed', 'placed', 'deactivated'].includes(seeker.status));
      }
    }

    return { ...updated, offerFoundOwnJob, foundOwnJobRecorded };
  }

  async createScheduledTasks(now = new Date()): Promise<{ created: number; missed: number }> {
    const policy = await this.pricingService.current();
    const graceDays = policy.followUpGraceDays;
    let created = 0;

    // 1. Sweep missed tasks
    const missedCutoff = new Date(now.getTime() - graceDays * 24 * 60 * 60 * 1000);
    const missedResult = await this.prisma.followUpTask.updateMany({
      where: {
        status: 'pending',
        dueAt: { lt: missedCutoff },
        // A matchmaker chase stays open until the result is recorded or the fee is paid (owner decision 12 Dec 2026).
        kind: { notIn: [...MATCHMAKER_FOLLOW_UP_KINDS] },
      },
      data: {
        status: 'missed',
      },
    });

    // 2. not_selected_day_7, _30, _90
    const notSelectedInterviews = await this.prisma.interview.findMany({
      where: {
        result: 'not_selected',
      },
    });

    const notSelectedIntervals: Array<{ days: number; kind: FollowUpKind }> = [
      { days: 7, kind: 'not_selected_day_7' },
      { days: 30, kind: 'not_selected_day_30' },
      { days: 90, kind: 'not_selected_day_90' },
    ];

    for (const interview of notSelectedInterviews) {
      const baseDate = interview.resultRecordedAt ?? interview.createdAt;
      const daysElapsed = Math.floor((now.getTime() - baseDate.getTime()) / (24 * 60 * 60 * 1000));

      for (const { days, kind } of notSelectedIntervals) {
        if (daysElapsed >= days) {
          const existing = await this.prisma.followUpTask.findFirst({
            where: {
              kind,
              relatedType: 'interview',
              relatedId: interview.id,
            },
          });

          if (!existing) {
            const code = await this.idService.generateCode('follow_up_task');
            await this.prisma.followUpTask.create({
              data: {
                code,
                kind,
                subjectType: 'job_seeker',
                subjectId: interview.jobSeekerId,
                relatedType: 'interview',
                relatedId: interview.id,
                dueAt: new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000),
                assignedStaffId: interview.proposedByStaffId,
                status: 'pending',
              },
            });
            created++;
          }
        }
      }
    }

    // 3. placement_check_in_day_7, _30
    const activePlacements = await this.prisma.placement.findMany({
      where: {
        joinedDate: { not: null },
        status: { in: ['confirmed', 'active', 'completed'] },
      },
      include: { business: true },
    });

    const placementIntervals: Array<{ days: number; kind: FollowUpKind }> = [
      { days: 7, kind: 'placement_check_in_day_7' },
      { days: 30, kind: 'placement_check_in_day_30' },
    ];

    for (const placement of activePlacements) {
      const baseDate = placement.joinedDate!;
      const daysElapsed = Math.floor((now.getTime() - baseDate.getTime()) / (24 * 60 * 60 * 1000));

      for (const { days, kind } of placementIntervals) {
        if (daysElapsed >= days) {
          const existing = await this.prisma.followUpTask.findFirst({
            where: {
              kind,
              relatedType: 'placement',
              relatedId: placement.id,
            },
          });

          if (!existing) {
            const code = await this.idService.generateCode('follow_up_task');
            await this.prisma.followUpTask.create({
              data: {
                code,
                kind,
                subjectType: 'job_seeker',
                subjectId: placement.jobSeekerId,
                relatedType: 'placement',
                relatedId: placement.id,
                dueAt: new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000),
                assignedStaffId: placement.business.accountAgentId ?? placement.createdByStaffId,
                status: 'pending',
              },
            });
            created++;
          }
        }
      }
    }

    // 4. refund_check
    const guaranteeDays = policy.jobSeekerGuaranteeDays;
    const candidates = await this.prisma.jobSeeker.findMany({
      where: {
        paymentReceivedAt: { not: null },
        // Rev 211: the refund check comes near the end of his 30 days, which start when paid AND ID passed.
        guaranteeStartsAt: { not: null },
        // 23 Dec 2026: no refund-check call task for a banned person.
        status: { notIn: ['placed', 'deactivated', 'closed', 'refunded', 'banned'] },
      },
      include: {
        hits: {
          where: {
            reason: { in: ['offer_declined', 'offer_no_reply', 'interview_no_show', 'offer_rejected'] },
            reversedAt: null,
            // Hits from an earlier guarantee (before he paid ₹499 again) no longer count.
            supersededAt: null,
          },
        },
        // The boss's role: an owner account under a CEO has no team (teamLeadOf gives null).
        registeredBy: { include: { reportsTo: { select: { role: true } } } },
      },
    });

    for (const candidate of candidates) {
      if (candidate.hits.length > 0) continue;
      const daysElapsed = Math.floor(
        (now.getTime() - candidate.guaranteeStartsAt!.getTime()) / (24 * 60 * 60 * 1000),
      );

      if (daysElapsed >= guaranteeDays - 2) {
        const existing = await this.prisma.followUpTask.findFirst({
          where: {
            kind: 'refund_check',
            subjectType: 'job_seeker',
            subjectId: candidate.id,
            // One refund check per guarantee: paying again starts a new one.
            createdAt: { gte: candidate.paymentReceivedAt! },
          },
        });

        if (!existing) {
          let assignedStaffId = candidate.registeredByStaffId;
          const lead = candidate.registeredBy ? teamLeadOf(candidate.registeredBy) : null;
          if (lead) {
            // A call agent of the same team (OwnTeam: teamLeadId links and the reporting line).
            const team = await new OwnTeam(this.prisma).memberIds(lead);
            const teamCallAgent = await this.prisma.staff.findFirst({
              where: {
                id: { in: team },
                role: 'call_agent',
              },
            });
            if (teamCallAgent) {
              assignedStaffId = teamCallAgent.id;
            }
          } else if (candidate.registeredBy?.role === 'call_agent') {
            assignedStaffId = candidate.registeredBy.id;
          }

          const code = await this.idService.generateCode('follow_up_task');
          await this.prisma.followUpTask.create({
            data: {
              code,
              kind: 'refund_check',
              subjectType: 'job_seeker',
              subjectId: candidate.id,
              dueAt: new Date(candidate.guaranteeStartsAt!.getTime() + guaranteeDays * 24 * 60 * 60 * 1000),
              assignedStaffId,
              status: 'pending',
            },
          });
          created++;
        }
      }
    }

    created += await this.createRepeatBusinessTasks(now, policy);

    return { created, missed: missedResult.count };
  }

  /**
   * N4 repeat-business reminders (confirmed 11 Nov). For the business's account agent
   * (or whoever created the placement when the business has none):
   * - day 30 after each employee joins (replacements included);
   * - the day after the 60-day guarantee ends, once per guarantee (the first
   *   employee's joining date starts it; replacements share the clock), only when
   *   the guarantee ran its course: not ended early or refunded, and no worker in
   *   the chain left and still unresolved.
   * Idempotent: one task per kind per placement. A reminder whose grace period has
   * already passed (for example a joining long before this feature) is not created.
   */
  private async createRepeatBusinessTasks(
    now: Date,
    policy: { followUpGraceDays: number; replacementWindowDays: number },
  ): Promise<number> {
    const dayMs = 24 * 60 * 60 * 1000;
    const graceMs = policy.followUpGraceDays * dayMs;
    const guaranteeCompleteDays = policy.replacementWindowDays + 1;
    let created = 0;

    const joined = await this.prisma.placement.findMany({
      where: {
        joinedDate: { not: null },
        status: { in: ['confirmed', 'active', 'completed', 'replaced'] },
      },
      include: { business: true },
    });

    for (const placement of joined) {
      const joinedDate = placement.joinedDate!;
      const elapsedMs = now.getTime() - joinedDate.getTime();
      const assignedStaffId = placement.business?.accountAgentId ?? placement.createdByStaffId ?? null;

      const day30Due = new Date(joinedDate.getTime() + REPEAT_BUSINESS_CHECK_IN_DAYS * dayMs);
      if (
        ['confirmed', 'active', 'completed'].includes(placement.status) &&
        elapsedMs >= REPEAT_BUSINESS_CHECK_IN_DAYS * dayMs &&
        now.getTime() <= day30Due.getTime() + graceMs
      ) {
        if (await this.createRepeatTaskOnce('repeat_business_day_30', placement, day30Due, assignedStaffId)) {
          created++;
        }
      }

      const isRoot = !placement.rootPlacementId || placement.rootPlacementId === placement.id;
      const day61Due = new Date(joinedDate.getTime() + guaranteeCompleteDays * dayMs);
      if (
        isRoot &&
        !placement.guaranteeEndedReason &&
        elapsedMs >= guaranteeCompleteDays * dayMs &&
        now.getTime() <= day61Due.getTime() + graceMs
      ) {
        const unresolved = await this.prisma.placement.findFirst({
          where: {
            OR: [{ id: placement.id }, { rootPlacementId: placement.id }],
            status: { in: ['dropped_out', 'guarantee_ended'] },
          },
          select: { id: true },
        });
        if (!unresolved && (await this.createRepeatTaskOnce('repeat_business_day_61', placement, day61Due, assignedStaffId))) {
          created++;
        }
      }
    }

    return created;
  }

  private async createRepeatTaskOnce(
    kind: 'repeat_business_day_30' | 'repeat_business_day_61',
    placement: { id: string; businessId: string },
    dueAt: Date,
    assignedStaffId: string | null,
  ): Promise<boolean> {
    const existing = await this.prisma.followUpTask.findFirst({
      where: { kind, relatedType: 'placement', relatedId: placement.id },
      select: { id: true },
    });
    if (existing) return false;
    const code = await this.idService.generateCode('follow_up_task');
    await this.prisma.followUpTask.create({
      data: {
        code,
        kind,
        subjectType: 'business',
        subjectId: placement.businessId,
        relatedType: 'placement',
        relatedId: placement.id,
        dueAt,
        assignedStaffId,
        status: 'pending',
      },
    });
    return true;
  }
}

import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CHASE_NEXT_CALL_MAX_DAYS, CHASE_NOTE_MAX_LENGTH, isMatchmakerChaseKind } from '../follow-up/follow-up.constants';
import {
  DAY_MS as WAITING_DAY_MS,
  feeUnpaid,
  interviewsToday,
  matchmakerWaitingCounts,
  resultsWaiting,
} from '../vacancy/matchmaker-waiting';
import { CallWorkClock, istDayStart } from './call-work-clock';
import { callLaneOf, mayUseMatchmakerLists } from './call-lane-scope';

/** The shortest note or the next-call time we accept; at least one of the two is needed. */
export interface MarkChasingBody {
  note?: unknown;
  nextCallAt?: unknown;
}

/**
 * The matchmaker's three lists and "Mark chasing" (owner decision 12 Dec 2026). Phones as the last 4 digits,
 * no rupee figure anywhere. A supply-lane agent is refused (403); a matchmaker or no-lane agent reads them.
 */
@Injectable()
export class MatchmakerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CallWorkClock,
    private readonly audit: AuditService,
  ) {}

  async lists(user: JwtPayload) {
    const lane = await callLaneOf(this.prisma, user.sub);
    if (!mayUseMatchmakerLists(lane)) throw new ForbiddenException('The matchmaker lists are for the matchmaker lane');
    const now = this.clock.now();
    const start = istDayStart(now);
    const day = { start, end: new Date(start.getTime() + WAITING_DAY_MS) };
    const [today, waiting, unpaid, counts] = await Promise.all([
      interviewsToday(this.prisma, now, day),
      resultsWaiting(this.prisma, now),
      feeUnpaid(this.prisma, now),
      matchmakerWaitingCounts(this.prisma, now),
    ]);
    return {
      now: now.toISOString(),
      lane,
      interviewsToday: today,
      waitingForResult: waiting,
      feeUnpaid: unpaid,
      counts: { interviewsToday: today.length, ...counts },
    };
  }

  /** The tiles on the call agent's Home: counts only. Null for a supply-lane agent. */
  async tiles(staffId: string, now: Date) {
    const lane = await callLaneOf(this.prisma, staffId);
    if (!mayUseMatchmakerLists(lane)) return null;
    return { lane, ...(await matchmakerWaitingCounts(this.prisma, now)) };
  }

  /**
   * "Mark chasing": the agent noted a call about the result or the fee. Keeps his note and the next call time on the task
   * (the task's due time). Only the task's own agent; a task nobody holds yet is taken by the first matchmaker or no-lane
   * agent who marks it. The audit row names ids and field names only, never the note.
   */
  async markChasing(user: JwtPayload, taskId: string, body: MarkChasingBody) {
    const lane = await callLaneOf(this.prisma, user.sub);
    if (!mayUseMatchmakerLists(lane)) throw new ForbiddenException('The chase tasks are for the matchmaker lane');
    const now = this.clock.now();
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, CHASE_NOTE_MAX_LENGTH) : null;
    let nextCallAt: Date | null = null;
    if (body?.nextCallAt !== undefined && body.nextCallAt !== null && body.nextCallAt !== '') {
      nextCallAt = typeof body.nextCallAt === 'string' ? new Date(body.nextCallAt) : new Date(Number.NaN);
      if (!Number.isFinite(nextCallAt.getTime())) throw new BadRequestException('nextCallAt must be a date and time');
      if (nextCallAt.getTime() <= now.getTime()) throw new BadRequestException('The next call time must be in the future');
      if (nextCallAt.getTime() > now.getTime() + CHASE_NEXT_CALL_MAX_DAYS * WAITING_DAY_MS) {
        throw new BadRequestException(`The next call time can be at most ${CHASE_NEXT_CALL_MAX_DAYS} days away`);
      }
    }
    if (!note && !nextCallAt) throw new BadRequestException('Write a note or pick the next call time');
    const task = await this.prisma.followUpTask.findUnique({ where: { id: taskId } });
    if (!task || !isMatchmakerChaseKind(task.kind)) throw new NotFoundException('Chase task not found');
    if (task.status !== 'pending') throw new BadRequestException('This chase is already closed');
    if (task.assignedStaffId && task.assignedStaffId !== user.sub) throw new ForbiddenException('This chase is with another agent');
    const data = { ...(note ? { notes: note } : {}), ...(nextCallAt ? { dueAt: nextCallAt } : {}), assignedStaffId: user.sub };
    const claimed = await this.prisma.followUpTask.updateMany({
      where: { id: task.id, status: 'pending', assignedStaffId: task.assignedStaffId },
      data,
    });
    if (claimed.count !== 1) throw new BadRequestException('This chase just changed; open the list again');
    await this.audit.log({
      actorId: user.sub,
      action: 'follow_up.chase_marked',
      entityType: 'follow_up_task',
      entityCode: task.code,
      before: { assignedStaffId: task.assignedStaffId },
      after: { kind: task.kind, relatedType: task.relatedType, relatedId: task.relatedId, assignedStaffId: user.sub },
      changedFields: [...(note ? ['notes'] : []), ...(nextCallAt ? ['dueAt'] : []), ...(task.assignedStaffId ? [] : ['assignedStaffId'])],
      reason: 'Matchmaker marked the chase',
    });
    return { taskId: task.id, code: task.code, kind: task.kind, nextCallAt: (nextCallAt ?? task.dueAt).toISOString(), note: note ?? task.notes };
  }
}

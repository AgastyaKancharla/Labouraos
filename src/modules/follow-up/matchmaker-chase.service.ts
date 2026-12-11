import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IdService } from '../../common/id/id.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CALL_LANE_MATCHMAKER, CALL_LANE_ROLE } from '../staff/call-lane';
import { resultChaseFrom } from '../vacancy/interview-result-chase';
import { FEE_WINDOW_HOURS, HOUR_MS } from '../vacancy/matchmaker-waiting';
import { FEE_CHASE_KIND, INTERVIEW_RESULT_CHASE_KIND } from './follow-up.constants';

/** One run looks at no more than this many interviews / placements (the next run takes the rest). */
const SWEEP_BATCH = 500;

export interface MatchmakerChaseSweepResult {
  resultTasksCreated: number;
  feeTasksCreated: number;
  closed: number;
  rerouted: number;
}

/**
 * Matchmaker chase tasks (owner decision 12 Dec 2026), made and closed by the 5-minute call-work sweep:
 *   - `interview_result_chase`: an interview whose slot ended and still has no result, from the next morning
 *     (`resultChaseFrom`, the one shared 10:30 IST constant, interview-result-chase.ts);
 *   - `fee_chase`: a selection whose fee is not paid after the 24-hour payment window.
 * One task per interview / placement, ever (a closed one is never made again). They go to a call agent in the
 * matchmaker lane (the one who booked it when he is one, else the one with the fewest open chases); with no
 * matchmaker in the company yet they stay unassigned and show to every matchmaker or no-lane agent.
 * They close themselves when the result is recorded or the fee is paid. A selection is NEVER cancelled for being unpaid.
 */
@Injectable()
export class MatchmakerChaseService {
  /** Rows read per page when walking the backlog (a field so a test can make it small). */
  protected batch = SWEEP_BATCH;

  private readonly logger = new Logger(MatchmakerChaseService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ids: IdService,
  ) {}

  async sweep(now: Date = new Date()): Promise<MatchmakerChaseSweepResult> {
    const closed = await this.closeFinished(now);
    const resultTasksCreated = await this.createResultChases(now);
    const feeTasksCreated = await this.createFeeChases(now);
    const rerouted = await this.reroute();
    return { resultTasksCreated, feeTasksCreated, closed, rerouted };
  }

  /** Active call agents in the matchmaker lane, each with the number of chase tasks he has open now. */
  private async matchmakers(): Promise<Map<string, number>> {
    const agents = await this.prisma.staff.findMany({
      where: { role: CALL_LANE_ROLE, status: 'active', callLane: CALL_LANE_MATCHMAKER },
      select: { id: true },
      orderBy: { code: 'asc' },
    });
    const open = agents.length
      ? await this.prisma.followUpTask.groupBy({
        by: ['assignedStaffId'],
        where: { assignedStaffId: { in: agents.map((a) => a.id) }, status: 'pending', kind: { in: [INTERVIEW_RESULT_CHASE_KIND, FEE_CHASE_KIND] } },
        _count: { _all: true },
      })
      : [];
    const counts = new Map(agents.map((a) => [a.id, 0]));
    for (const row of open) if (row.assignedStaffId) counts.set(row.assignedStaffId, row._count._all);
    return counts;
  }

  /** The booker when he is a matchmaker, else the matchmaker with the fewest open chases (and counts him in). */
  private pick(counts: Map<string, number>, preferred: string | null): string | null {
    if (preferred && counts.has(preferred)) {
      counts.set(preferred, (counts.get(preferred) ?? 0) + 1);
      return preferred;
    }
    let best: string | null = null;
    for (const [id, n] of counts) if (best === null || n < (counts.get(best) ?? 0)) best = id;
    if (best) counts.set(best, (counts.get(best) ?? 0) + 1);
    return best;
  }

  private async createResultChases(now: Date): Promise<number> {
    const counts = await this.matchmakers();
    let created = 0;
    // Walks the whole backlog page by page (a cursor), so rows beyond the first page are never starved by older ones that already have a task.
    let cursor: string | undefined;
    for (;;) {
      const page = await this.prisma.interview.findMany({
        where: { status: 'confirmed', resultRecordedAt: null, slotEndsAt: { lte: now } },
        select: { id: true, businessId: true, proposedByStaffId: true, slotEndsAt: true },
        orderBy: [{ slotEndsAt: 'asc' }, { id: 'asc' }],
        take: this.batch,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (page.length === 0) break;
      cursor = page[page.length - 1].id;
      const due = page.filter((w) => resultChaseFrom(w.slotEndsAt).getTime() <= now.getTime());
      if (due.length > 0) {
        const had = await this.prisma.followUpTask.findMany({
          where: { kind: INTERVIEW_RESULT_CHASE_KIND, relatedType: 'interview', relatedId: { in: due.map((d) => d.id) } },
          select: { relatedId: true },
        });
        const done = new Set(had.map((h) => h.relatedId));
        for (const row of due) {
          if (done.has(row.id)) continue;
          created += await this.make(INTERVIEW_RESULT_CHASE_KIND, 'interview', row.id, row.businessId, resultChaseFrom(row.slotEndsAt), this.pick(counts, row.proposedByStaffId));
        }
      }
      if (page.length < this.batch) break;
    }
    return created;
  }

  private async createFeeChases(now: Date): Promise<number> {
    const windowEnd = new Date(now.getTime() - FEE_WINDOW_HOURS * HOUR_MS);
    const counts = await this.matchmakers();
    let created = 0;
    let cursor: string | undefined;
    for (;;) {
      const page = await this.prisma.placement.findMany({
        where: {
          status: 'awaiting_payment', paidAt: null, selectedAt: { not: null },
          OR: [{ paymentDueAt: { lte: now } }, { paymentDueAt: null, selectedAt: { lte: windowEnd } }],
        },
        select: { id: true, businessId: true, createdByStaffId: true, paymentDueAt: true, selectedAt: true },
        orderBy: [{ selectedAt: 'asc' }, { id: 'asc' }],
        take: this.batch,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (page.length === 0) break;
      cursor = page[page.length - 1].id;
      const had = await this.prisma.followUpTask.findMany({
        where: { kind: FEE_CHASE_KIND, relatedType: 'placement', relatedId: { in: page.map((u) => u.id) } },
        select: { relatedId: true },
      });
      const done = new Set(had.map((h) => h.relatedId));
      for (const row of page) {
        if (done.has(row.id)) continue;
        const dueAt = row.paymentDueAt ?? new Date((row.selectedAt as Date).getTime() + FEE_WINDOW_HOURS * HOUR_MS);
        created += await this.make(FEE_CHASE_KIND, 'placement', row.id, row.businessId, dueAt, this.pick(counts, row.createdByStaffId));
      }
      if (page.length < this.batch) break;
    }
    return created;
  }

  private async make(kind: string, relatedType: 'interview' | 'placement', relatedId: string, businessId: string, dueAt: Date, assignedStaffId: string | null): Promise<number> {
    try {
      const code = await this.ids.generateCode('follow_up_task');
      await this.prisma.followUpTask.create({
        data: { code, kind, subjectType: 'business', subjectId: businessId, relatedType, relatedId, dueAt, assignedStaffId },
      });
      return 1;
    } catch (error) {
      // One bad row never stops the others; the next run tries it again.
      this.logger.error(`Could not make a ${kind} task for ${relatedType} ${relatedId}: ${(error as Error).message}`);
      return 0;
    }
  }

  /** Closes chases whose reason is gone: the result is recorded (or the interview ended another way), the fee is paid (or the selection ended). */
  private async closeFinished(now: Date): Promise<number> {
    const open = await this.prisma.followUpTask.findMany({
      where: { kind: { in: [INTERVIEW_RESULT_CHASE_KIND, FEE_CHASE_KIND] }, status: 'pending' },
      select: { id: true, kind: true, relatedId: true },
      take: 2000,
    });
    if (open.length === 0) return 0;
    const interviewIds = open.filter((t) => t.kind === INTERVIEW_RESULT_CHASE_KIND && t.relatedId).map((t) => t.relatedId as string);
    const placementIds = open.filter((t) => t.kind === FEE_CHASE_KIND && t.relatedId).map((t) => t.relatedId as string);
    const [interviews, placements] = await Promise.all([
      interviewIds.length ? this.prisma.interview.findMany({ where: { id: { in: interviewIds } }, select: { id: true, status: true, resultRecordedAt: true } }) : Promise.resolve([]),
      placementIds.length ? this.prisma.placement.findMany({ where: { id: { in: placementIds } }, select: { id: true, status: true, paidAt: true } }) : Promise.resolve([]),
    ]);
    const interviewById = new Map(interviews.map((i) => [i.id, i]));
    const placementById = new Map(placements.map((p) => [p.id, p]));
    let closed = 0;
    for (const task of open) {
      let answer: string | null = null;
      if (task.kind === INTERVIEW_RESULT_CHASE_KIND) {
        const i = task.relatedId ? interviewById.get(task.relatedId) : undefined;
        if (!i) answer = 'interview_gone';
        else if (i.resultRecordedAt) answer = 'result_recorded';
        else if (i.status !== 'confirmed') answer = 'interview_closed';
      } else {
        const p = task.relatedId ? placementById.get(task.relatedId) : undefined;
        if (!p) answer = 'selection_gone';
        else if (p.paidAt || p.status !== 'awaiting_payment') answer = p.paidAt ? 'fee_paid' : 'selection_ended';
      }
      if (!answer) continue;
      const res = await this.prisma.followUpTask.updateMany({ where: { id: task.id, status: 'pending' }, data: { status: 'done', completedAt: now, answer } });
      closed += res.count;
    }
    return closed;
  }

  /** An open chase held by someone who is no longer an active matchmaker (or by nobody) goes to a matchmaker, when there is one. */
  private async reroute(): Promise<number> {
    const counts = await this.matchmakers();
    if (counts.size === 0) return 0;
    const open = await this.prisma.followUpTask.findMany({
      where: {
        kind: { in: [INTERVIEW_RESULT_CHASE_KIND, FEE_CHASE_KIND] }, status: 'pending',
        OR: [{ assignedStaffId: null }, { assignedStaffId: { notIn: [...counts.keys()] } }],
      },
      select: { id: true, assignedStaffId: true },
      take: SWEEP_BATCH,
    });
    let moved = 0;
    for (const task of open) {
      const to = this.pick(counts, null);
      if (!to) break;
      const where: Prisma.FollowUpTaskWhereInput = { id: task.id, status: 'pending', assignedStaffId: task.assignedStaffId };
      moved += (await this.prisma.followUpTask.updateMany({ where, data: { assignedStaffId: to } })).count;
    }
    return moved;
  }
}

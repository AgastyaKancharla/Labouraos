import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { JobHandler, LABOURA_JOBS_QUEUE, jobQueue, startScheduledJob } from './job-queue';
import { PrismaService } from '../common/prisma/prisma.service';
import { recordJobRun } from './job-run-recorder';
import { INTERVAL_JOB_MS } from './job-schedules';
import { runsJobs } from '../common/process/process-role';
import { MissedCallAssigner } from '../modules/telephony/missed-call-assigner.service';
import { WorkHandoverService } from '../modules/follow-up/work-handover.service';
import { ReachRuleService } from '../modules/missed-call-rule/reach-rule.service';
import { PlacePinService } from '../modules/job-seeker/place-pin.service';
import { MatchmakerChaseService } from '../modules/follow-up/matchmaker-chase.service';

/** Every job shares one queue (src/jobs/job-queue.ts, AGENTS.md §9a). */
export const CALL_WORK_SWEEP_QUEUE = LABOURA_JOBS_QUEUE;
export const CALL_WORK_SWEEP = 'sweep-call-work';

/**
 * Every few minutes (21 Nov fixes, Master Guide rev 202): hands out missed
 * calls to agents on shift (at shift start and all day), bells the Team Lead
 * after 15 minutes and the Manager after an hour without a first call back,
 * spreads the open call work of an agent not logged in an hour after their
 * shift start, and gives people and sign-ups back after a leave.
 */
@Injectable()
export class CallWorkSweepJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CallWorkSweepJob.name);
  private queue: Queue | null = null;
  private worker: Worker | null = null;

  constructor(
    private readonly missedCalls: MissedCallAssigner,
    private readonly handover: WorkHandoverService,
    private readonly chases: MatchmakerChaseService,
    /** Records a JobRun row for every scheduled run (optional only for unit tests). */
    @Optional() private readonly prisma?: PrismaService,
    /** Switch reach_rule: closes the missed calls of people reached or not reachable (optional only for unit tests). */
    @Optional() private readonly reach?: ReachRuleService,
    /** 1 Jan 2027: puts people whose area is only in words on the map (optional only for unit tests). */
    @Optional() private readonly pins?: PlacePinService,
  ) {}

  getQueue(): Queue {
    this.queue = jobQueue.queue();
    return this.queue;
  }

  /** What the shared job worker runs for this job (src/jobs/job-queue.ts). */
  readonly handle: JobHandler = () => recordJobRun(this.prisma, CALL_WORK_SWEEP, () => this.process());

  getWorker(): Worker {
    this.worker = jobQueue.worker(CALL_WORK_SWEEP, this.handle);
    return this.worker;
  }

  async schedule(): Promise<void> {
    await this.getQueue().upsertJobScheduler(
      'call-work-sweep-scheduler',
      { every: INTERVAL_JOB_MS.callWorkSweep },
      { name: CALL_WORK_SWEEP, opts: { removeOnComplete: true, removeOnFail: 100 } },
    );
  }

  /** Counts per kind, so "Run now" shows what the run did. */
  async process(now: Date = new Date()) {
    const leaves = await this.handover.sweepLeaves(now);
    const noShows = await this.handover.sweepNoShows(now);
    // Before the hand-out, so a person reached by WhatsApp is closed and not given to an agent (switch reach_rule; off = nothing).
    const reached = (await this.reach?.sweep(now)) ?? { reached: 0, couldNotReach: 0 };
    const missed = await this.missedCalls.sweep(now);
    const back = await this.handover.returnAfterLeave(now);
    // 12 Dec 2026: the matchmaker's result and fee chase tasks are made and closed here.
    const chase = await this.chases.sweep(now);
    // Last, and never in the way of the calls: a map service that is down only leaves people without a place for now.
    const pins = (await this.pins?.sweep().catch((error: Error) => { this.logger.warn(`Places not looked up: ${error.message}`); return null; })) ?? { placed: 0, notFound: 0 };
    return {
      peoplePlacedOnMap: pins.placed,
      placesNotFound: pins.notFound,
      missedCallsAssigned: missed.assigned,
      missedCallsWaiting: missed.waiting,
      missedCallBells: missed.bells,
      missedCallsReached: reached.reached,
      missedCallsCouldNotReach: reached.couldNotReach,
      leaveAgents: leaves.agents,
      leaveItemsMoved: leaves.moved,
      noShowAgents: noShows.agents,
      noShowItemsMoved: noShows.moved,
      returnedAfterLeave: back.returned,
      chaseResultTasks: chase.resultTasksCreated,
      chaseFeeTasks: chase.feeTasksCreated,
      chasesClosed: chase.closed,
      chasesRerouted: chase.rerouted,
    };
  }

  async onModuleInit(): Promise<void> {
    if (!runsJobs()) return;
    await startScheduledJob({
      name: CALL_WORK_SWEEP,
      handler: this.handle,
      schedule: () => this.schedule(),
      startWorker: () => this.getWorker(),
      onError: (message) => this.logger.warn(`Could not initialize CallWorkSweepJob BullMQ worker: ${message}`),
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.close();
  }

  /** Stops handling this job here. The shared queue and Worker stay up (JobQueueLifecycle stops them at shutdown). */
  async close(): Promise<void> {
    jobQueue.release(CALL_WORK_SWEEP);
    this.worker = null;
    this.queue = null;
  }
}

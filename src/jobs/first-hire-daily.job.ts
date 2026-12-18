import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { JobHandler, LABOURA_JOBS_QUEUE, jobQueue, startScheduledJob } from './job-queue';
import { PrismaService } from '../common/prisma/prisma.service';
import { recordJobRun } from './job-run-recorder';
import { PlacementService } from '../modules/placement/placement.service';
import { dailyInIndia } from './job-schedules';
import { runsJobs } from '../common/process/process-role';
import { BusinessVerificationService } from '../modules/business/business-verification.service';

/**
 * Every job shares one queue (see job-queue.ts).
 *
 * 15 Dec 2026 (owner: the joining reward is removed): this job was "daily-joining-reward". Besides the
 * reward it did the ₹499 first-hire work below, which stays. The old job name and scheduler are in
 * RETIRED_JOBS (job-catalog.ts) so a schedule left in Redis is removed, not retried.
 */
export const FIRST_HIRE_DAILY_QUEUE = LABOURA_JOBS_QUEUE;
export const FIRST_HIRE_DAILY_SWEEP = 'daily-first-hire';

@Injectable()
export class FirstHireDailyJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FirstHireDailyJob.name);
  private queue: Queue | null = null;
  private worker: Worker | null = null;

  constructor(
    private readonly placementService: PlacementService,
    /** Records a JobRun row for every scheduled run (optional only for unit tests). */
    @Optional() private readonly prisma?: PrismaService,
    /** 18 Dec 2026 (owner: no Team Lead check of a business): the daily sweep of businesses left in pending_tl_check. */
    @Optional() private readonly businessVerification?: BusinessVerificationService,
  ) {}

  getQueue(): Queue {
    this.queue = jobQueue.queue();
    return this.queue;
  }

  /** What the shared job worker runs for this job (src/jobs/job-queue.ts). */
  readonly handle: JobHandler = () => recordJobRun(this.prisma, FIRST_HIRE_DAILY_SWEEP, () => this.process());

  getWorker(): Worker {
    this.worker = jobQueue.worker(FIRST_HIRE_DAILY_SWEEP, this.handle);
    return this.worker;
  }

  async schedule(): Promise<void> {
    await this.getQueue().upsertJobScheduler(
      'daily-first-hire-scheduler',
      dailyInIndia('firstHireDaily'),
      {
        name: FIRST_HIRE_DAILY_SWEEP,
        opts: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 60_000 },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
    );
  }

  async triggerJob(): Promise<string | undefined> {
    const job = await this.getQueue().add(
      FIRST_HIRE_DAILY_SWEEP,
      { timestamp: new Date().toISOString() },
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: true,
        removeOnFail: false,
      },
    );
    return job.id;
  }

  async process(now = new Date()): Promise<{ firstHireRefunds: number; firstHiresRecorded: number }> {
    // CEO check 5 Dec 2026: an older ₹499 recorded as paid outside the app gets its payment row first.
    const firstHiresRecorded = await this.placementService.recordEarlierPaidOutsideFirstHires(now);
    // C2-30: a ₹499 paid outside that was stored as ₹499 + GST is put back to the ₹499 received.
    await this.placementService.correctPaidOutsideFirstHireAmounts?.(now);
    // C2-31: every received ₹499 first hire has its own invoice.
    await this.placementService.issueMissingFirstHireInvoices?.();
    // C2-05: a vacancy whose every opening is filled closes as filled (and opens again if one frees).
    await this.placementService.syncVacancies?.(undefined, now);
    // 1 Dec 2026: the ₹499 first hire refunded when no one was selected in 15 days (daily, same run).
    const firstHireRefunds = await this.placementService.queueFirstHireRefunds(now);
    // 18 Dec 2026 (owner): a business still waiting for the removed Team Lead check is verified by its
    // field agent's visit proof, or sent for a verification visit (idempotent; nothing to do is a no-op).
    await this.sweepBusinessChecks();
    return { firstHireRefunds, firstHiresRecorded };
  }

  /** The pending_tl_check sweep (BusinessVerificationService.sweepTeamLeadChecks); a failure never stops the job. */
  async sweepBusinessChecks(): Promise<void> {
    if (!this.businessVerification) return;
    try {
      const tally = await this.businessVerification.sweepTeamLeadChecks();
      if (tally.checked) this.logger.log(`Businesses waiting for the old Team Lead check: ${JSON.stringify(tally)}`);
    } catch (error: unknown) {
      this.logger.error(`Business check sweep failed: ${String(error)}`);
    }
  }

  async onModuleInit(): Promise<void> {
    // Only the worker process runs jobs and registers schedulers. The web
    // process may still build the queue on demand to enqueue a manual run.
    if (!runsJobs()) return;
    // Once at start, not waiting on it: older ₹499s recorded outside the app get their payment row.
    void Promise.resolve()
      .then(() => this.placementService.recordEarlierPaidOutsideFirstHires())
      .then(() => this.placementService.correctPaidOutsideFirstHireAmounts?.())
      .then(() => this.placementService.issueMissingFirstHireInvoices?.())
      .then(() => this.placementService.syncVacancies?.())
      .catch((error: unknown) => this.logger.error(`Recording earlier paid-outside ₹499s failed: ${String(error)}`))
      // 18 Dec 2026 (owner): once at start, the businesses left in pending_tl_check (see sweepBusinessChecks).
      .then(() => this.sweepBusinessChecks());
    await startScheduledJob({
      name: FIRST_HIRE_DAILY_SWEEP,
      handler: this.handle,
      schedule: () => this.schedule(),
      startWorker: () => this.getWorker(),
      onError: (message) => this.logger.warn(`Could not initialize FirstHireDailyJob BullMQ worker: ${message}`),
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.close();
  }

  /** Stops handling this job here. The shared queue and Worker stay up (JobQueueLifecycle stops them at shutdown). */
  async close(): Promise<void> {
    jobQueue.release(FIRST_HIRE_DAILY_SWEEP);
    this.worker = null;
    this.queue = null;
  }
}

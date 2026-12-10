import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { JobHandler, LABOURA_JOBS_QUEUE, jobQueue, startScheduledJob } from './job-queue';
import { PrismaService } from '../common/prisma/prisma.service';
import { recordJobRun } from './job-run-recorder';
import { HrRetentionResult, HrRetentionService } from '../modules/hr-reports/hr-retention.service';
import { dailyInIndia } from './job-schedules';
import { runsJobs } from '../common/process/process-role';

/** Every job shares one queue (see job-queue.ts). */
export const HR_RETENTION_QUEUE = LABOURA_JOBS_QUEUE;
export const HR_RETENTION_SWEEP = 'daily-hr-retention';

/**
 * Nightly HR data retention (plan 5.6, PR 28): ID, address and police papers a set period after the person
 * left. Dry run (counts only, nothing deleted) unless `HR_RETENTION_DRY_RUN=0`. The periods are in
 * `src/modules/hr/hr-retention.ts`, marked "lawyer to confirm".
 */
@Injectable()
export class HrRetentionJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HrRetentionJob.name);
  private queue: Queue | null = null;
  private worker: Worker | null = null;

  constructor(
    private readonly hrRetention: HrRetentionService,
    /** Records a JobRun row for every scheduled run (optional only for unit tests). */
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  getQueue(): Queue {
    this.queue = jobQueue.queue();
    return this.queue;
  }

  /** What the shared job worker runs for this job (src/jobs/job-queue.ts). */
  readonly handle: JobHandler = () => recordJobRun(this.prisma, HR_RETENTION_SWEEP, () => this.process());

  getWorker(): Worker {
    this.worker = jobQueue.worker(HR_RETENTION_SWEEP, this.handle);
    return this.worker;
  }

  async schedule(): Promise<void> {
    await this.getQueue().upsertJobScheduler(
      'daily-hr-retention-scheduler',
      dailyInIndia('hrRetention'),
      {
        name: HR_RETENTION_SWEEP,
        opts: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 60_000 },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
    );
  }

  async process(now = new Date()): Promise<HrRetentionResult> {
    return this.hrRetention.sweep(now);
  }

  async onModuleInit(): Promise<void> {
    // Only the worker process runs jobs and registers schedulers.
    if (!runsJobs()) return;
    await startScheduledJob({
      name: HR_RETENTION_SWEEP,
      handler: this.handle,
      schedule: () => this.schedule(),
      startWorker: () => this.getWorker(),
      onError: (message) => this.logger.warn(`Could not initialize HrRetentionJob BullMQ worker: ${message}`),
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.close();
  }

  /** Stops handling this job here. The shared queue and Worker stay up (JobQueueLifecycle stops them at shutdown). */
  async close(): Promise<void> {
    jobQueue.release(HR_RETENTION_SWEEP);
    this.worker = null;
    this.queue = null;
  }
}

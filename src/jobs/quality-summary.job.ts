import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { JobHandler, LABOURA_JOBS_QUEUE, jobQueue, startScheduledJob } from './job-queue';
import { PrismaService } from '../common/prisma/prisma.service';
import { recordJobRun } from './job-run-recorder';
import { QualitySummaryService, QualitySummaryResult } from '../modules/quality-feedback/quality-summary.service';
import { dailyInIndia } from './job-schedules';
import { runsJobs } from '../common/process/process-role';

/** Audit feedback (9 Dec 2026): 9:15 AM IST every day; on a Monday and on the 1st it tells each person how last week / last month went (QualitySummaryService). */
export const QUALITY_SUMMARY_QUEUE = LABOURA_JOBS_QUEUE;
export const QUALITY_SUMMARY_SWEEP = 'daily-quality-summary';

@Injectable()
export class QualitySummaryJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(QualitySummaryJob.name);
  private queue: Queue | null = null;
  private worker: Worker | null = null;

  constructor(
    private readonly summaries: QualitySummaryService,
    /** Records a JobRun row for every scheduled run (optional only for unit tests). */
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  getQueue(): Queue {
    this.queue = jobQueue.queue();
    return this.queue;
  }

  /** What the shared job worker runs for this job (src/jobs/job-queue.ts). */
  readonly handle: JobHandler = () => recordJobRun(this.prisma, QUALITY_SUMMARY_SWEEP, () => this.process());

  getWorker(): Worker {
    this.worker = jobQueue.worker(QUALITY_SUMMARY_SWEEP, this.handle);
    return this.worker;
  }

  async schedule(): Promise<void> {
    await this.getQueue().upsertJobScheduler(
      'daily-quality-summary-scheduler',
      dailyInIndia('qualitySummary'),
      {
        name: QUALITY_SUMMARY_SWEEP,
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
      QUALITY_SUMMARY_SWEEP,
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

  async process(now = new Date()): Promise<QualitySummaryResult> {
    return this.summaries.run(now);
  }

  async onModuleInit(): Promise<void> {
    // Only the worker process runs jobs and registers schedulers. The web
    // process may still build the queue on demand to enqueue a manual run.
    if (!runsJobs()) return;
    await startScheduledJob({
      name: QUALITY_SUMMARY_SWEEP,
      handler: this.handle,
      schedule: () => this.schedule(),
      startWorker: () => this.getWorker(),
      onError: (message) => this.logger.warn(`Could not initialize QualitySummaryJob BullMQ worker: ${message}`),
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.close();
  }

  /** Stops handling this job here. The shared queue and Worker stay up (JobQueueLifecycle stops them at shutdown). */
  async close(): Promise<void> {
    jobQueue.release(QUALITY_SUMMARY_SWEEP);
    this.worker = null;
    this.queue = null;
  }
}

import { FutureFollowUpService } from '../modules/contact-outcome/future-follow-up.service';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { JobHandler, LABOURA_JOBS_QUEUE, jobQueue, startScheduledJob } from './job-queue';
import { PrismaService } from '../common/prisma/prisma.service';
import { recordJobRun } from './job-run-recorder';
import { INTERVAL_JOB_MS } from './job-schedules';
import { runsJobs } from '../common/process/process-role';
import { WhatsAppInboxService } from '../modules/whatsapp-inbox/whatsapp-inbox.service';
import { WhatsAppEventsService } from '../modules/whatsapp-inbox/whatsapp-events.service';
import { WhatsAppInboxClock } from '../modules/whatsapp-inbox/whatsapp-inbox.clock';
import { JobSeekerFlowService } from '../modules/job-seeker/job-seeker-flow.service';
import { WhatsAppBotService } from '../modules/whatsapp-inbox/whatsapp-bot.service';
import { SalesBotHook } from '../modules/whatsapp-inbox/sales-bot.hook';

/** Every job shares one queue (src/jobs/job-queue.ts, AGENTS.md §9a). */
export const WHATSAPP_INBOX_QUEUE = LABOURA_JOBS_QUEUE;
export const WHATSAPP_INBOX_SWEEP = 'sweep-whatsapp-inbox';

/**
 * Every 2 minutes (Master Guide rev 202, 21 Nov): hands out WhatsApp
 * conversations and referral partners' leads to call agents on shift (queued
 * ones at shift start), counts working waiting time, rings the Team Lead after
 * 15 working minutes unanswered and the Manager after 2 hours, and sends the
 * automatic event messages (registration done, stopped part-way, stuck at
 * payment) with SMS as fallback, and sends the SMS backup of every WhatsApp
 * not delivered within 1 working hour (rev 211). Also the job seeker's "what is done, what is
 * left" messages after 7 idle minutes (owner, 10 Dec 2026: every 2 minutes, so 7 to 9 minutes;
 * they used to ride the 5-minute notification sweep). Also the details bot's one nudge after 30 quiet
 * minutes (details bot v2, owner, 18 Dec 2026).
 */
@Injectable()
export class WhatsAppInboxJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WhatsAppInboxJob.name);
  private queue: Queue | null = null;
  private worker: Worker | null = null;

  constructor(
    private readonly inbox: WhatsAppInboxService,
    private readonly events: WhatsAppEventsService,
    private readonly clock: WhatsAppInboxClock,
    /** Records a JobRun row for every scheduled run (optional only for unit tests). */
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly jobSeekerFlow?: JobSeekerFlowService,
    @Optional() private readonly bot?: WhatsAppBotService,
    // Owner, 21 Dec 2026: the outcome "Future" sends one WhatsApp on the 1st of the month (9 AM to 9 PM only).
    @Optional() private readonly futureFollowUp?: FutureFollowUpService,
    @Optional() private readonly salesBot?: SalesBotHook,
  ) {}

  getQueue(): Queue {
    this.queue = jobQueue.queue();
    return this.queue;
  }

  /** What the shared job worker runs for this job (src/jobs/job-queue.ts). */
  readonly handle: JobHandler = () => recordJobRun(this.prisma, WHATSAPP_INBOX_SWEEP, () => this.process());

  getWorker(): Worker {
    this.worker = jobQueue.worker(WHATSAPP_INBOX_SWEEP, this.handle);
    return this.worker;
  }

  async schedule(): Promise<void> {
    await this.getQueue().upsertJobScheduler(
      'whatsapp-inbox-scheduler',
      { every: INTERVAL_JOB_MS.whatsappInbox },
      { name: WHATSAPP_INBOX_SWEEP, opts: { removeOnComplete: true, removeOnFail: 100 } },
    );
  }

  async process(now: Date = this.clock.now()) {
    // Owner, 25 Dec 2026: chats follow the agent who spoke to the person. First, so the share-out below sees who holds what.
    let followCalls: { looked: number; moved: number } | { failed: true };
    try {
      followCalls = await this.inbox.sweepChatsFollowingCalls(now);
    } catch (error) {
      this.logger.warn(`Chats following calls failed: ${(error as Error).message}`);
      followCalls = { failed: true };
    }
    const inbox = await this.inbox.sweep(now);
    const events = await this.events.sweep(now);
    // 10 Dec 2026: "what is done, what is left" after 7 idle minutes (job seekers). A failure here never stops the rest.
    let stepsLeft: { sent: number; quietHours?: true } | { failed: true } | null = null;
    if (this.jobSeekerFlow) {
      try {
        stepsLeft = await this.jobSeekerFlow.sendProgressReminders(now);
      } catch (error) {
        this.logger.warn(`Steps-left reminders failed: ${(error as Error).message}`);
        stepsLeft = { failed: true };
      }
    }
    // Details bot v2 (owner, 18 Dec 2026): one nudge per chat after 30 quiet minutes. A failure here never stops the rest.
    let botNudges: { nudged: number; quietHours?: true } | { failed: true } | null = null;
    if (this.bot) {
      try {
        botNudges = await this.bot.sweepNudges(now);
      } catch (error) {
        this.logger.warn(`Details bot nudges failed: ${(error as Error).message}`);
        botNudges = { failed: true };
      }
    }
    // Sales bot (owner, 28 Dec 2026): missed answers, its two follow-ups, and people who paid. A failure here never stops the rest.
    let salesBot: Record<string, number> | { failed: true } | null = null;
    try {
      salesBot = (await this.salesBot?.sweep(now)) ?? null;
    } catch (error) {
      this.logger.warn(`Sales bot sweep failed: ${(error as Error).message}`);
      salesBot = { failed: true };
    }
    // Owner, 21 Dec 2026: "Future" outcomes due today get their one WhatsApp. A failure here never stops the rest.
    let future: { sent: number; skipped: number; quietHours?: true } | { failed: true } | null = null;
    if (this.futureFollowUp) {
      try {
        future = await this.futureFollowUp.sweep(now);
      } catch (error) {
        this.logger.warn(`Future follow-up messages failed: ${(error as Error).message}`);
        future = { failed: true };
      }
    }
    // WhatsApp first, SMS as backup (rev 211): WhatsApps not delivered within 1 working hour get their SMS.
    const smsBackups = await this.events.sweepSmsBackups(now);
    return { followCalls, inbox, events, stepsLeft, botNudges, salesBot, future, smsBackups };
  }

  async onModuleInit(): Promise<void> {
    if (!runsJobs()) return;
    await startScheduledJob({
      name: WHATSAPP_INBOX_SWEEP,
      handler: this.handle,
      schedule: () => this.schedule(),
      startWorker: () => this.getWorker(),
      onError: (message) => this.logger.warn(`Could not initialize WhatsAppInboxJob BullMQ worker: ${message}`),
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.close();
  }

  /** Stops handling this job here. The shared queue and Worker stay up (JobQueueLifecycle stops them at shutdown). */
  async close(): Promise<void> {
    jobQueue.release(WHATSAPP_INBOX_SWEEP);
    this.worker = null;
    this.queue = null;
  }
}

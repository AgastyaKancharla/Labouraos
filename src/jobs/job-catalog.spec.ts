import * as fs from 'fs';
import * as path from 'path';
import { INBOX_PROJECT_QUEUE, INBOX_PROJECT_SWEEP } from './inbox-project.job';
import { JOB_CATALOG, schedulerSetKey } from './job-catalog';
import { CLAIM_OVERDUE_QUEUE, CLAIM_OVERDUE_SWEEP } from './claim-overdue.job';
import { FOLLOW_UP_QUEUE, FOLLOW_UP_SWEEP } from './follow-up.job';
import { FORGOTTEN_LOGOUT_QUEUE, FORGOTTEN_LOGOUT_SWEEP } from './forgotten-logout.job';
import { INTERVIEW_REPLY_QUEUE, INTERVIEW_REPLY_SWEEP } from './interview-reply.job';
import { FIRST_HIRE_DAILY_QUEUE, FIRST_HIRE_DAILY_SWEEP } from './first-hire-daily.job';
import { NO_PICKUP_EVALUATION_QUEUE, NO_PICKUP_EVALUATION_JOB } from './no-pickup-evaluation.job';
import { NOTIFICATION_SWEEP_QUEUE, NOTIFICATION_SWEEP } from './notification-sweep.job';
import { CUSTOMER_PUSH_QUEUE, CUSTOMER_PUSH_ROUND } from './customer-push.job';
import { CUSTOMER_PUSH_CHECK_RECEIPTS, CUSTOMER_PUSH_SEND_NOW } from '../modules/customer-notification/customer-notification.constants';
import { PATTERN_FLAGS_QUEUE, PATTERN_FLAGS_SWEEP } from './pattern-flags.job';
import { PLACEMENT_COMPLETION_QUEUE, PLACEMENT_COMPLETION_SWEEP } from './placement-completion.job';
import { RETENTION_CLEANUP_QUEUE, RETENTION_CLEANUP_SWEEP } from './retention-cleanup.job';
import { LABOURA_JOBS_QUEUE } from './job-queue';
import { SHORTAGE_TASKS_QUEUE, SHORTAGE_TASKS_SWEEP } from './shortage-tasks.job';
import { WEEKLY_REPORT_QUEUE, WEEKLY_REPORT_RUN } from './weekly-report.job';
import { WIN_BACK_QUEUE, WIN_BACK_SWEEP } from './win-back.job';
import { BUSINESS_INTERVIEW_DAY_QUEUE, BUSINESS_INTERVIEW_DAY_SWEEP } from './business-interview-day.job';
import { QUALITY_SUMMARY_QUEUE, QUALITY_SUMMARY_SWEEP } from './quality-summary.job';
import { SIGNUP_TRACKER_QUEUE, SIGNUP_TRACKER_SWEEP } from './signup-tracker.job';
import { WHATSAPP_INBOX_QUEUE, WHATSAPP_INBOX_SWEEP } from './whatsapp-inbox.job';
import { CALL_WORK_SWEEP_QUEUE, CALL_WORK_SWEEP } from './call-work-sweep.job';
import { HR_RETENTION_QUEUE, HR_RETENTION_SWEEP } from './hr-retention.job';
import { FILE_BACKUP_QUEUE, FILE_BACKUP_SWEEP } from './file-backup.job';
import { RETENTION_JOB_NAME } from '../modules/retention/retention.service';

describe('Job catalog: every repeating job, as plain data for the schedule keeper and /health/ready', () => {
  const byKey = Object.fromEntries(JOB_CATALOG.map((e) => [e.key, e]));

  it('matches each job file: queue name and JobRun name', () => {
    const expected: Record<string, [string, string]> = {
      claimOverdue: [CLAIM_OVERDUE_QUEUE, CLAIM_OVERDUE_SWEEP],
      followUp: [FOLLOW_UP_QUEUE, FOLLOW_UP_SWEEP],
      forgottenLogout: [FORGOTTEN_LOGOUT_QUEUE, FORGOTTEN_LOGOUT_SWEEP],
      interviewReply: [INTERVIEW_REPLY_QUEUE, INTERVIEW_REPLY_SWEEP],
      firstHireDaily: [FIRST_HIRE_DAILY_QUEUE, FIRST_HIRE_DAILY_SWEEP],
      noPickupEvaluation: [NO_PICKUP_EVALUATION_QUEUE, NO_PICKUP_EVALUATION_JOB],
      notificationSweep: [NOTIFICATION_SWEEP_QUEUE, NOTIFICATION_SWEEP],
      customerPush: [CUSTOMER_PUSH_QUEUE, CUSTOMER_PUSH_ROUND],
      patternFlags: [PATTERN_FLAGS_QUEUE, PATTERN_FLAGS_SWEEP],
      placementCompletion: [PLACEMENT_COMPLETION_QUEUE, PLACEMENT_COMPLETION_SWEEP],
      // Retention records its own JobRun rows, under the retention service's name.
      retentionCleanup: [RETENTION_CLEANUP_QUEUE, RETENTION_JOB_NAME],
      shortageTasks: [SHORTAGE_TASKS_QUEUE, SHORTAGE_TASKS_SWEEP],
      weeklyReport: [WEEKLY_REPORT_QUEUE, WEEKLY_REPORT_RUN],
      winBack: [WIN_BACK_QUEUE, WIN_BACK_SWEEP],
      businessInterviewDay: [BUSINESS_INTERVIEW_DAY_QUEUE, BUSINESS_INTERVIEW_DAY_SWEEP],
      qualitySummary: [QUALITY_SUMMARY_QUEUE, QUALITY_SUMMARY_SWEEP],
      signupTracker: [SIGNUP_TRACKER_QUEUE, SIGNUP_TRACKER_SWEEP],
      whatsappInbox: [WHATSAPP_INBOX_QUEUE, WHATSAPP_INBOX_SWEEP],
      callWorkSweep: [CALL_WORK_SWEEP_QUEUE, CALL_WORK_SWEEP],
      hrRetention: [HR_RETENTION_QUEUE, HR_RETENTION_SWEEP],
      fileBackup: [FILE_BACKUP_QUEUE, FILE_BACKUP_SWEEP],
      inboxProject: [INBOX_PROJECT_QUEUE, INBOX_PROJECT_SWEEP],
    };
    expect(Object.keys(byKey).sort()).toEqual(Object.keys(expected).sort());
    for (const [key, [queue, runName]] of Object.entries(expected)) {
      expect({ key, queue: byKey[key].queue, runName: byKey[key].runName }).toEqual({ key, queue, runName });
    }
  });

  it('puts every job in the one shared queue, each under its own job name (what the shared worker dispatches on)', () => {
    const expected: Record<string, string> = {
      claimOverdue: CLAIM_OVERDUE_SWEEP,
      followUp: FOLLOW_UP_SWEEP,
      forgottenLogout: FORGOTTEN_LOGOUT_SWEEP,
      interviewReply: INTERVIEW_REPLY_SWEEP,
      firstHireDaily: FIRST_HIRE_DAILY_SWEEP,
      noPickupEvaluation: NO_PICKUP_EVALUATION_JOB,
      notificationSweep: NOTIFICATION_SWEEP,
      customerPush: CUSTOMER_PUSH_ROUND,
      patternFlags: PATTERN_FLAGS_SWEEP,
      placementCompletion: PLACEMENT_COMPLETION_SWEEP,
      retentionCleanup: RETENTION_CLEANUP_SWEEP,
      shortageTasks: SHORTAGE_TASKS_SWEEP,
      weeklyReport: WEEKLY_REPORT_RUN,
      winBack: WIN_BACK_SWEEP,
      businessInterviewDay: BUSINESS_INTERVIEW_DAY_SWEEP,
      qualitySummary: QUALITY_SUMMARY_SWEEP,
      signupTracker: SIGNUP_TRACKER_SWEEP,
      whatsappInbox: WHATSAPP_INBOX_SWEEP,
      callWorkSweep: CALL_WORK_SWEEP,
      hrRetention: HR_RETENTION_SWEEP,
      fileBackup: FILE_BACKUP_SWEEP,
      inboxProject: INBOX_PROJECT_SWEEP,
    };
    for (const entry of JOB_CATALOG) {
      expect({ key: entry.key, queue: entry.queue }).toEqual({ key: entry.key, queue: LABOURA_JOBS_QUEUE });
      expect({ key: entry.key, jobName: entry.jobName }).toEqual({ key: entry.key, jobName: expected[entry.key] });
    }
    const names = JOB_CATALOG.map((e) => e.jobName);
    expect(new Set(names).size).toBe(names.length);
    // ...and no job name clashes with the one-off recording copy job.
    expect(names).not.toContain('copy-recording');
    // ...nor with the customer push one-off jobs (a "send now" kick and a receipt check).
    expect(names).not.toContain(CUSTOMER_PUSH_SEND_NOW);
    expect(names).not.toContain(CUSTOMER_PUSH_CHECK_RECEIPTS);
  });

  it('lists the scheduler id of every file that registers a BullMQ job scheduler', () => {
    const dir = __dirname;
    const ids = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'))
      .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))
      .flatMap((src) => [...src.matchAll(/upsertJobScheduler\(\s*'([^']+)'/g)].map((m) => m[1]));
    expect(ids.length).toBeGreaterThanOrEqual(14);
    expect(ids.sort()).toEqual(JOB_CATALOG.map((e) => e.schedulerId).sort());
  });

  it('reads BullMQ\'s scheduler set under the default bull: prefix', () => {
    expect(schedulerSetKey('win-back')).toBe('bull:win-back:repeat');
  });
});

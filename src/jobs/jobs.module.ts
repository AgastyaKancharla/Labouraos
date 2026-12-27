import { ContactOutcomeModule } from '../modules/contact-outcome/contact-outcome.module';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module';
import { JobSeekerModule } from '../modules/job-seeker/job-seeker.module';
import { AuthModule } from '../common/auth/auth.module';
import { AuditModule } from '../common/audit/audit.module';
import { NoPickupEvaluationJob } from './no-pickup-evaluation.job';
import { SweepMonitoringService } from './sweep-monitoring.service';
import { JobsController } from './jobs.controller';
import { MessageModule } from '../modules/message/message.module';
import { VacancyModule } from '../modules/vacancy/vacancy.module';
import { InterviewReplyJob } from './interview-reply.job';
import { AppMeetingModule } from '../modules/app-meeting/app-meeting.module';
import { FieldSellingModule } from '../modules/field-selling/field-selling.module';
import { PlacementCompletionJob } from './placement-completion.job';
import { ClaimOverdueJob } from './claim-overdue.job';
import { FollowUpJob } from './follow-up.job';
import { PatternFlagsJob } from './pattern-flags.job';
import { FirstHireDailyJob } from './first-hire-daily.job';
import { RetentionCleanupJob } from './retention-cleanup.job';
import { PlacementModule } from '../modules/placement/placement.module';
import { FollowUpModule } from '../modules/follow-up/follow-up.module';
import { ReviewFlagModule } from '../modules/review-flag/review-flag.module';
import { RetentionModule } from '../modules/retention/retention.module';
import { AttendanceModule } from '../modules/attendance/attendance.module';
import { ForgottenLogoutJob } from './forgotten-logout.job';
import { WorkerHeartbeatService } from './worker-heartbeat.service';
import { GrowthModule } from '../modules/growth/growth.module';
import { ShortageTasksJob } from './shortage-tasks.job';
import { WinBackJob } from './win-back.job';
import { InboxProjectJob } from './inbox-project.job';
import { InboxItemsModule } from '../modules/inbox-items/inbox-items.module';
import { FileBackupJob } from './file-backup.job';
import { FileBackupModule } from '../modules/file-backup/file-backup.module';
import { BusinessInterviewDayJob } from './business-interview-day.job';
import { QualitySummaryJob } from './quality-summary.job';
import { QualityFeedbackModule } from '../modules/quality-feedback/quality-feedback.module';
import { HrRetentionJob } from './hr-retention.job';
import { HrReportsModule } from '../modules/hr-reports/hr-reports.module';
import { WhatsAppInboxJob } from './whatsapp-inbox.job';
import { WhatsAppInboxModule } from '../modules/whatsapp-inbox/whatsapp-inbox.module';
import { NotificationSweepJob } from './notification-sweep.job';
import { NotificationModule } from '../modules/notification/notification.module';
import { RefundPriorityModule } from '../modules/refund-priority/refund-priority.module';
import { WeeklyReportModule } from '../modules/weekly-report/weekly-report.module';
import { WeeklyReportJob } from './weekly-report.job';
import { JobScheduleKeeper } from './job-schedule-keeper.service';
import { JobRunNowController } from './job-run-now.controller';
import { JobQueueLifecycle } from './job-queue.lifecycle';
import { CustomerPushJob } from './customer-push.job';
import { CustomerNotificationModule } from '../modules/customer-notification/customer-notification.module';
import { SignupTrackerJob } from './signup-tracker.job';
import { CallWorkSweepJob } from './call-work-sweep.job';
import { TelephonyModule } from '../modules/telephony/telephony.module';
import { MissedCallRuleModule } from '../modules/missed-call-rule/missed-call-rule.module';
import { SignupTrackerModule } from '../modules/signup-tracker/signup-tracker.module';
import { BusinessVerificationModule } from '../modules/business/business-verification.module';

@Module({
  imports: [PrismaModule, JobSeekerModule, AuthModule, AuditModule, MessageModule, VacancyModule, PlacementModule, FollowUpModule, ReviewFlagModule, RetentionModule, AttendanceModule, GrowthModule, NotificationModule, RefundPriorityModule, FieldSellingModule, WeeklyReportModule, CustomerNotificationModule, SignupTrackerModule, WhatsAppInboxModule, TelephonyModule, QualityFeedbackModule, HrReportsModule, FileBackupModule, BusinessVerificationModule, ContactOutcomeModule, InboxItemsModule, MissedCallRuleModule, AppMeetingModule],
  controllers: [JobsController, JobRunNowController],
  providers: [NoPickupEvaluationJob, SweepMonitoringService, InterviewReplyJob, PlacementCompletionJob, ClaimOverdueJob, FollowUpJob, PatternFlagsJob, FirstHireDailyJob, RetentionCleanupJob, ForgottenLogoutJob, WorkerHeartbeatService, ShortageTasksJob, WinBackJob, NotificationSweepJob, WeeklyReportJob, CustomerPushJob, SignupTrackerJob, WhatsAppInboxJob, JobScheduleKeeper, JobQueueLifecycle, CallWorkSweepJob, BusinessInterviewDayJob, QualitySummaryJob, HrRetentionJob, FileBackupJob, InboxProjectJob],
  exports: [NoPickupEvaluationJob, SweepMonitoringService, PlacementCompletionJob, ClaimOverdueJob, FollowUpJob, PatternFlagsJob, FirstHireDailyJob, RetentionCleanupJob, ForgottenLogoutJob, ShortageTasksJob, WinBackJob, NotificationSweepJob, WeeklyReportJob, CustomerPushJob, SignupTrackerJob, WhatsAppInboxJob, JobScheduleKeeper, CallWorkSweepJob, BusinessInterviewDayJob, QualitySummaryJob, HrRetentionJob, FileBackupJob, InboxProjectJob],
})
export class JobsModule {}


import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './common/prisma/prisma.module';
import { NumberProofModule } from './common/number-proof/number-proof.module';
import { PageGateModule } from './common/page-gate/page-gate.module';
import { IdModule } from './common/id/id.module';
import { AuthModule } from './common/auth/auth.module';
import { RbacModule } from './common/rbac/rbac.module';
import { AuditModule } from './common/audit/audit.module';
import { EditPolicyModule } from './common/edit-policy/edit-policy.module';
import { AnonymisationModule } from './common/anonymisation/anonymisation.module';
import { OtpModule } from './common/otp/otp.module';
import { BypassChargeModule } from './modules/bypass-charge/bypass-charge.module';
import { JobSeekerModule } from './modules/job-seeker/job-seeker.module';
import { JobSeekerFlowEventsModule } from './modules/job-seeker/job-seeker-flow-events';
import { ReferralModule } from './modules/referral/referral.module';
import { PaymentModule } from './modules/payment/payment.module';
import { JobsModule } from './jobs/jobs.module';
import { BusinessModule } from './modules/business/business.module';
import { VacancyModule } from './modules/vacancy/vacancy.module';
import { FieldAgentModule } from './modules/field-agent/field-agent.module';
import { PlacementModule } from './modules/placement/placement.module';
import { FirstHireModule } from './modules/first-hire/first-hire.module';
import { PayLinksModule } from './modules/pay-links/pay-links.module';
import { BusinessJourneyModule } from './modules/business-journey/business-journey.module';
import { ExtraNumberModule } from './modules/extra-number/extra-number.module';
import { PaymentProofModule } from './modules/payment-proof/payment-proof.module';
import { PricingModule } from './modules/pricing/pricing.module';
import { ConsoleModule } from './modules/console/console.module';
import { TelephonyModule } from './modules/telephony/telephony.module';
import { CallModule } from './modules/call/call.module';
import { MessageModule } from './modules/message/message.module';
import { WhatsAppInboxModule } from './modules/whatsapp-inbox/whatsapp-inbox.module';
import { CallRequestModule } from './modules/call-request/call-request.module';
import { InboxItemsModule } from './modules/inbox-items/inbox-items.module';
import { WhatsAppModule } from './common/whatsapp/whatsapp.module';
import { StaffModule } from './modules/staff/staff.module';
import { TargetModule } from './modules/target/target.module';
import { MatchesModule } from './modules/matches/matches.module';
import { MatchmakingModule } from './modules/matchmaking/matchmaking.module';
import { VacancyMarksModule } from './modules/vacancy-marks/vacancy-marks.module';
import { VacancyListModule } from './modules/vacancy-list/vacancy-list.module';
import { StatusHistoryModule } from './modules/status-history/status-history.module';
import { ReviewFlagModule } from './modules/review-flag/review-flag.module';
import { LoginCodeModule } from './modules/login-code/login-code.module';
import { PasswordResetModule } from './modules/password-reset/password-reset.module';
import { RefundModule } from './modules/refund/refund.module';
import { ObservabilityModule } from './common/observability/observability.module';
import { ConsentModule } from './modules/consent/consent.module';
import { LegalModule } from './modules/legal/legal.module';
import { ConductModule } from './modules/conduct/conduct.module';
import { FollowUpModule } from './modules/follow-up/follow-up.module';
import { PayoutAccountModule } from './modules/payout-account/payout-account.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { NotificationModule } from './modules/notification/notification.module';
import { RefundPriorityModule } from './modules/refund-priority/refund-priority.module';
import { RetentionModule } from './modules/retention/retention.module';
import { WebAppModule } from './modules/web-app/web-app.module';
import { ScreensCallRegistrationModule } from './modules/screens-call-registration/screens-call-registration.module';
import { FieldSellingModule } from './modules/field-selling/field-selling.module';
import { CeoPortalModule } from './modules/ceo-portal/ceo-portal.module';
import { ListGraphsModule } from './modules/list-graphs/list-graphs.module';
import { CeoScoreboardModule } from './modules/ceo-scoreboard/ceo-scoreboard.module';
import { CeoHomeModule } from './modules/ceo-home/ceo-home.module';
import { DataRequestModule } from './modules/data-request/data-request.module';
import { ProfileDeletionModule } from './modules/profile-deletion/profile-deletion.module';
import { AreaModule } from './modules/area/area.module';
import { LiveModule } from './common/live/live.module';
import { ScreensCallAgentModule } from './modules/screens-call-agent/screens-call-agent.module';
import { ScreensManagerModule } from './modules/screens-manager/screens-manager.module';
import { FinanceModule } from './modules/finance/finance.module';
import { HrModule } from './modules/hr/hr.module';
import { HrInsuranceModule } from './modules/hr-insurance/hr-insurance.module';
import { HrLettersModule } from './modules/hr-letters/hr-letters.module';
import { HrTrainingModule } from './modules/hr-training/hr-training.module';
import { HrPerformanceModule } from './modules/hr-performance/hr-performance.module';
import { HrReportsModule } from './modules/hr-reports/hr-reports.module';
import { ContactOutcomeModule } from './modules/contact-outcome/contact-outcome.module';
import { ContactSummaryModule } from './modules/contact-summary/contact-summary.module';
import { RuntimeSwitchModule } from './common/runtime-switch/runtime-switch.module';
import { RegistrationStepsModule } from './modules/registration-steps/registration-steps.module';
import { HrCasesModule } from './modules/hr-cases/hr-cases.module';
import { HrHiringModule } from './modules/hr-hiring/hr-hiring.module';
import { HrJoinersModule } from './modules/hr-hiring/hr-joiners.module';
import { FieldVisitModule } from './modules/field-visit/field-visit.module';
import { ScreensFieldModule } from './modules/screens-field/screens-field.module';
import { MapsLinkModule } from './modules/maps-link/maps-link.module';
import { RegistrationDraftModule } from './modules/registration-draft/registration-draft.module';
import { CallbackLeadModule } from './modules/callback-lead/callback-lead.module';
import { ProfileStuckModule } from './modules/profile-stuck/profile-stuck.module';
import { StaffDayModule } from './modules/staff-day/staff-day.module';
import { PersonTimelineModule } from './modules/person-timeline/person-timeline.module';
import { ProfileJobSeekerModule } from './modules/profile-job-seeker/profile-job-seeker.module';
import { RequestsModule } from './modules/requests/requests.module';
import { ComplaintsModule } from './modules/complaints/complaints.module';
import { PlaybookModule } from './modules/playbook/playbook.module';
import { CompanyPlanModule } from './modules/company-plan/company-plan.module';
import { TargetSplitHooksModule } from './modules/company-plan/target-split.hooks';
import { ScreensTeamLeadModule } from './modules/screens-team-lead/screens-team-lead.module';
import { QualityFeedbackModule } from './modules/quality-feedback/quality-feedback.module';
import { IdempotencyModule } from './common/idempotency/idempotency.module';
import { CustomerAuthModule } from './common/customer-auth/customer-auth.module';
import { CustomerAccountModule } from './modules/customer-account/customer-account.module';
import { AppChatModule } from './modules/app-chat/app-chat.module';
import { SalesBotModule } from './modules/sales-bot/sales-bot.module';
import { CustomerAppModule } from './modules/customer-app/customer-app.module';
import { CustomerNotificationModule } from './modules/customer-notification/customer-notification.module';
import { SignupTrackerModule } from './modules/signup-tracker/signup-tracker.module';
import { APP_GUARD } from '@nestjs/core';
import { JobSeekerListModule } from './modules/job-seeker-list/job-seeker-list.module';
import { PlainQueryGuard } from './common/http/plain-query';
import { PublicRateLimitGuard } from './common/http/public-rate-limit.guard';
import { BusinessListModule } from './modules/business-list/business-list.module';
import { ProfileBusinessModule } from './modules/profile-business/profile-business.module';

@Module({
  imports: [
    CeoPortalModule,
    CeoScoreboardModule,
    DataRequestModule,
    ProfileDeletionModule,
    FinanceModule,
    HrLettersModule,
    HrInsuranceModule,
    HrTrainingModule,
    HrPerformanceModule,
    HrReportsModule,
    ContactOutcomeModule,
    ContactSummaryModule,
    RuntimeSwitchModule,
    RegistrationStepsModule,
    HrCasesModule,
    HrHiringModule,
    AreaModule,
    ObservabilityModule,
    PrismaModule,
    NumberProofModule,
    PageGateModule,
    IdempotencyModule,
    LiveModule,
    IdModule,
    AuthModule,
    RbacModule,
    AuditModule,
    EditPolicyModule,
    AnonymisationModule,
    RetentionModule,
    OtpModule,
    WhatsAppModule,
    JobSeekerFlowEventsModule,
    JobSeekerModule,
    ReferralModule,
    PaymentModule,
    JobsModule,
    BusinessModule,
    VacancyModule,
    FieldAgentModule,
    PlacementModule,
    FirstHireModule,
    PayLinksModule,
    BusinessJourneyModule,
    ExtraNumberModule,
    PaymentProofModule,
    RefundModule,
    PricingModule,
    ConsoleModule,
    TelephonyModule,
    CallModule,
    MessageModule,
    WhatsAppInboxModule,
    CallRequestModule,
    InboxItemsModule,
    StaffModule,
    // After StaffModule: HR's exit close uses StaffService, and Nest registers routes in this order
    // (StaffController's GET /staff/:id must not come before GET /staff/sessions).
    HrModule,
    StatusHistoryModule,
    ReviewFlagModule,
    LoginCodeModule,
    PasswordResetModule,
    TargetModule,
    MatchesModule,
    MatchmakingModule,
    VacancyMarksModule,
    VacancyListModule,
    ConsentModule,
    LegalModule,
    ConductModule,
    FollowUpModule,
    PayoutAccountModule,
    AttendanceModule,
    NotificationModule,
    RefundPriorityModule,
    HealthModule,
    ScreensCallRegistrationModule,
    FieldSellingModule,
    ScreensCallAgentModule,
    ScreensManagerModule,
    WebAppModule,
    BypassChargeModule,
    FieldVisitModule,
    ScreensFieldModule,
    MapsLinkModule,
    RegistrationDraftModule,
    CallbackLeadModule,
    ProfileStuckModule,
    StaffDayModule,
    PersonTimelineModule,
    RequestsModule,
    ComplaintsModule,
    PlaybookModule,
    CompanyPlanModule,
    TargetSplitHooksModule,
    ScreensTeamLeadModule,
    QualityFeedbackModule,
    // Customer app (separate sign-in realm). Registered once here so the agents
    // filling these folders never edit this file.
    CustomerAuthModule,
    CustomerAccountModule,
    CustomerAppModule,
    AppChatModule,
    CustomerNotificationModule,
    SignupTrackerModule,
    // After StaffModule on purpose (see HrJoinersModule).
    HrJoinersModule,
    JobSeekerListModule,
    BusinessListModule,
    ProfileBusinessModule,
    // Last on purpose: its imports must be scanned where they already were, so route order (staff/sessions before staff/:id) is unchanged.
    ProfileJobSeekerModule,
    ListGraphsModule,
    // After everything else: its sections import other modules, which must be scanned where they already were (route order).
    CeoHomeModule,
    SalesBotModule,
  ],
  providers: [
    // M4: one per-address limit across every @Public() route.
    { provide: APP_GUARD, useClass: PublicRateLimitGuard },
    // Security IN-2: query values are plain text only.
    { provide: APP_GUARD, useClass: PlainQueryGuard },
  ],
})
export class AppModule {}


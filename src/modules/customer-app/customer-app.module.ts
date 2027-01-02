import { MapsLinkModule } from '../maps-link/maps-link.module';
import { CustomerShopSearchService } from './customer-shop-search.service';
import { Module } from '@nestjs/common';
import { LegalModule } from '../legal/legal.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { CustomerAccountModule } from '../customer-account/customer-account.module';
import { JobSeekerModule } from '../job-seeker/job-seeker.module';
import { BusinessModule } from '../business/business.module';
import { ReferralModule } from '../referral/referral.module';
import { ConsentModule } from '../consent/consent.module';
import { PricingModule } from '../pricing/pricing.module';
import { VacancyModule } from '../vacancy/vacancy.module';
import { RegistrationJourneyService } from '../job-seeker/registration-journey.service';
import { CustomerAppController } from './customer-app.controller';
import { CustomerHomeService } from './customer-home.service';
import { CustomerRegistrationService } from './customer-registration.service';
import { CustomerRequestsService } from './customer-requests.service';
import { CustomerPermissionsService } from './customer-permissions.service';
import { CustomerOptionsService } from './customer-options.service';
import { CustomerWorkersService } from './customer-workers.service';
import { CustomerReferralLeadsService } from './customer-referral-leads.service';
import { CustomerFirstHireService } from './customer-first-hire.service';
import { CustomerReuseService } from './customer-reuse.service';
import { CustomerInterviewChangeService } from './customer-interview-change.service';
import { FirstHireModule } from '../first-hire/first-hire.module';
import { PayoutAccountModule } from '../payout-account/payout-account.module';
import { MessageModule } from '../message/message.module';
import { TradeModule } from '../trade/trade.module';
import { CustomerProfileDetailsService } from './customer-profile-details.service';
import { CustomerPhoneChangeService } from './customer-phone-change.service';
import { CustomerHiringController } from './customer-hiring.controller';
import { CustomerAgreementService } from './customer-agreement.service';
import { CustomerDetailChangeController } from './customer-detail-change.controller';
import { CustomerDetailChangeService } from './customer-detail-change.service';
import { CustomerHiringService } from './customer-hiring.service';
import { CustomerDeletionDeskController } from './customer-deletion-desk.controller';
import { CustomerDeletionDeskService } from './customer-deletion-desk.service';
import { CustomerSelfDeletionService } from './customer-self-deletion.service';
import { DataRequestModule } from '../data-request/data-request.module';
import { AnonymisationModule } from '../../common/anonymisation/anonymisation.module';
import { NotificationModule } from '../notification/notification.module';
// Customer app v3 (6 Dec 2026): job seeker journey, payments, partner referrals and earnings.
import { CustomerJourneyController } from './customer-journey.controller';
import { CustomerJourneyService } from './customer-journey.service';
import { CustomerPaymentsService } from './customer-payments.service';
import { CustomerPartnerController } from './customer-partner.controller';
import { CustomerPartnerService } from './customer-partner.service';
// "Jobs for me", "People for my vacancy" and "Interested" (switch app_jobs_and_people, off by default).
import { CustomerInterestController } from './customer-interest.controller';
import { CustomerInterestService } from './customer-interest.service';
// The new app (docs §30), each part behind its own switch, off by default.
import { AppBlueCoreModule } from '../app-blue/app-blue-core.module';
import { AppBlueController } from '../app-blue/app-blue.controller';
import { AppApplicationsService } from '../app-blue/app-applications.service';
import { AppCallsService } from '../app-blue/app-calls.service';
import { AppJobsService } from '../app-blue/app-jobs.service';
import { AppRequestsService } from '../app-blue/app-requests.service';
import { ComplaintsModule } from '../complaints/complaints.module';
import { TelephonyModule } from '../telephony/telephony.module';
import { AppMeetingModule } from '../app-meeting/app-meeting.module';
import { CustomerNotificationModule } from '../customer-notification/customer-notification.module';

/**
 * Customer app: self-registration, link issuing, Home status, vacancy drafts,
 * call-me-back, "a worker left" reports, partners' leads and deletion requests for job seekers, businesses and referral
 * partners (docs/customer-app-api.md). Calls the existing job seeker,
 * business, referral, consent and vacancy services. Agent A owns this folder.
 */
@Module({
  imports: [PrismaModule, CustomerAccountModule, JobSeekerModule, BusinessModule, ReferralModule, ConsentModule, PricingModule, VacancyModule, LegalModule, FirstHireModule, PayoutAccountModule, MessageModule, TradeModule, NotificationModule, CustomerNotificationModule, DataRequestModule, AnonymisationModule, AppMeetingModule, MapsLinkModule, AppBlueCoreModule, ComplaintsModule, TelephonyModule],
  controllers: [CustomerAppController, CustomerHiringController, CustomerJourneyController, CustomerPartnerController, CustomerDetailChangeController, CustomerInterestController, CustomerDeletionDeskController, AppBlueController],
  providers: [CustomerShopSearchService, CustomerRegistrationService, CustomerHomeService, CustomerRequestsService, CustomerOptionsService, CustomerPermissionsService, CustomerWorkersService, CustomerReferralLeadsService, CustomerFirstHireService, CustomerReuseService, RegistrationJourneyService, CustomerInterviewChangeService, CustomerProfileDetailsService, CustomerPhoneChangeService, CustomerHiringService,
    CustomerJourneyService, CustomerPaymentsService, CustomerPartnerService, CustomerAgreementService, CustomerDetailChangeService, CustomerInterestService, CustomerDeletionDeskService, CustomerSelfDeletionService,
    AppApplicationsService, AppJobsService, AppRequestsService, AppCallsService],
})
export class CustomerAppModule {}

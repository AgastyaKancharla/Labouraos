import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { AuditModule } from '../../common/audit/audit.module';
import { PricingModule } from '../pricing/pricing.module';
import { PaymentModule } from '../payment/payment.module';
import { ReviewFlagModule } from '../review-flag/review-flag.module';
import { BusinessVerificationModule } from '../business/business-verification.module';
import { MapsLinkModule } from '../maps-link/maps-link.module';
import { VacancyModule } from '../vacancy/vacancy.module';
import { CustomerNotificationModule } from '../customer-notification/customer-notification.module';
import { AppBlueCoreModule } from '../app-blue/app-blue-core.module';
import { AppMeetingController } from './app-meeting.controller';
import { AppMeetingService } from './app-meeting.service';
import { AppPositionRefundController } from './app-position-refund.controller';
import { AppShopCheckController } from './app-shop-check.controller';
import { AppShopCheckService } from './app-shop-check.service';

/** Paid interviews in the Laboura app (switch app_interviews, off by default; docs/customer-app-api.md §26). */
@Module({
  imports: [PrismaModule, AuditModule, PricingModule, PaymentModule, ReviewFlagModule, VacancyModule, BusinessVerificationModule, MapsLinkModule, CustomerNotificationModule, AppBlueCoreModule],
  controllers: [AppMeetingController, AppPositionRefundController, AppShopCheckController],
  providers: [AppMeetingService, AppShopCheckService],
  exports: [AppMeetingService, AppShopCheckService],
})
export class AppMeetingModule {}

import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { AuditModule } from '../../common/audit/audit.module';
import { PricingModule } from '../pricing/pricing.module';
import { PaymentModule } from '../payment/payment.module';
import { ReviewFlagModule } from '../review-flag/review-flag.module';
import { VacancyModule } from '../vacancy/vacancy.module';
import { CustomerNotificationModule } from '../customer-notification/customer-notification.module';
import { AppMeetingController } from './app-meeting.controller';
import { AppMeetingService } from './app-meeting.service';

/** Paid interviews in the Laboura app (switch app_interviews, off by default; docs/customer-app-api.md §26). */
@Module({
  imports: [PrismaModule, AuditModule, PricingModule, PaymentModule, ReviewFlagModule, VacancyModule, CustomerNotificationModule],
  controllers: [AppMeetingController],
  providers: [AppMeetingService],
  exports: [AppMeetingService],
})
export class AppMeetingModule {}

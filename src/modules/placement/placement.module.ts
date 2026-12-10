import { Module } from '@nestjs/common';
import { MessageModule } from '../message/message.module';
import { ReportingScopeModule } from '../staff/reporting-scope.module';
import { CustomerNotificationModule } from '../customer-notification/customer-notification.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { IdModule } from '../../common/id/id.module';
import { AuditModule } from '../../common/audit/audit.module';
import { RbacModule } from '../../common/rbac/rbac.module';
import { JobSeekerModule } from '../job-seeker/job-seeker.module';
import { PaymentModule } from '../payment/payment.module';
import { PricingModule } from '../pricing/pricing.module';
import { ReviewFlagModule } from '../review-flag/review-flag.module';
import { PlacementService } from './placement.service';
import { WorkerLeftService } from './worker-left.service';
import { JoiningDateChangeService } from './joining-date-change.service';
import { PlacementController, PlacementInvoiceCopyController, VacancyPlacementController } from './placement.controller';

@Module({
  imports: [PrismaModule, IdModule, AuditModule, RbacModule, JobSeekerModule, PaymentModule, PricingModule, ReviewFlagModule, MessageModule, CustomerNotificationModule, ReportingScopeModule],
  controllers: [PlacementInvoiceCopyController, VacancyPlacementController, PlacementController],
  providers: [PlacementService, WorkerLeftService, JoiningDateChangeService],
  exports: [PlacementService, JoiningDateChangeService],
})
export class PlacementModule {}

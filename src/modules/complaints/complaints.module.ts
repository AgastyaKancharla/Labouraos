import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { IdModule } from '../../common/id/id.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { NotificationModule } from '../notification/notification.module';
import { ReportingScopeModule } from '../staff/reporting-scope.module';
import { ComplaintBellsService } from './complaint-bells.service';
import { ComplaintsController } from './complaints.controller';
import { ComplaintsService } from './complaints.service';

/** The complaints module: log, route, track, escalate and close (10 Dec 2026). */
@Module({
  imports: [PrismaModule, AuditModule, IdModule, NotificationModule, ReportingScopeModule],
  controllers: [ComplaintsController],
  providers: [ComplaintsService, ComplaintBellsService],
  exports: [ComplaintsService],
})
export class ComplaintsModule {}

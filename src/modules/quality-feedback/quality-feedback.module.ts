import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { AttendanceModule } from '../attendance/attendance.module';
import { NotificationModule } from '../notification/notification.module';
import { AuditThreadController } from './audit-thread.controller';
import { AuditThreadService } from './audit-thread.service';
import { MyQualityController } from './my-quality.controller';
import { MyQualityService } from './my-quality.service';
import { QualityBellsService } from './quality-bells.service';
import { ManagerQualityReviewController, QualityReviewController } from './quality-review.controller';
import { QualityReviewService } from './quality-review.service';

/** Audit feedback to agents (9 Dec 2026 plan): what an agent sees of the audits of his own calls. */
@Module({
  imports: [PrismaModule, AuditModule, AttendanceModule, NotificationModule],
  controllers: [MyQualityController, AuditThreadController, QualityReviewController, ManagerQualityReviewController],
  providers: [MyQualityService, QualityBellsService, AuditThreadService, QualityReviewService],
  exports: [MyQualityService, QualityBellsService, AuditThreadService, QualityReviewService],
})
export class QualityFeedbackModule {}

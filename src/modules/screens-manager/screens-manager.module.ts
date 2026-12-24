import { StaffPhotoModule } from '../staff/staff-photo.module';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { AuditModule } from '../../common/audit/audit.module';
import { IdModule } from '../../common/id/id.module';
import { ReportingScopeModule } from '../staff/reporting-scope.module';
import { AttendanceModule } from '../attendance/attendance.module';
import { RefundPriorityModule } from '../refund-priority/refund-priority.module';
import { ReviewFlagModule } from '../review-flag/review-flag.module';
import { NotificationModule } from '../notification/notification.module';
import { TargetModule } from '../target/target.module';
import { RequestsModule } from '../requests/requests.module';
import { CompanyPlanModule } from '../company-plan/company-plan.module';
import { ScreensManagerController } from './screens-manager.controller';
import { ManagerTreeService } from './manager-tree.service';
import { ManagerPlanService } from './manager-plan.service';
import { ManagerPeopleService } from './manager-people.service';
import { ManagerOpsService } from './manager-ops.service';
import { ManagerTargetsService } from './manager-targets.service';
import { ManagerRecordsService } from './manager-records.service';
import { RecordSectionsService } from './record-sections.service';
import { CeoAssignController } from './ceo-assign.controller';
import { CeoPortalModule } from '../ceo-portal/ceo-portal.module';

/** Manager portal read endpoints (MG-* designs), scoped to the Manager's own reporting tree. */
@Module({
  imports: [PrismaModule, AuditModule, IdModule, ReportingScopeModule, AttendanceModule, RefundPriorityModule, ReviewFlagModule, NotificationModule, TargetModule, RequestsModule, CompanyPlanModule, StaffPhotoModule, CeoPortalModule],
  controllers: [ScreensManagerController, CeoAssignController],
  providers: [ManagerTreeService, ManagerPlanService, ManagerPeopleService, ManagerOpsService, ManagerTargetsService, ManagerRecordsService, RecordSectionsService],
  exports: [ManagerTreeService, ManagerPlanService, ManagerRecordsService, RecordSectionsService],
})
export class ScreensManagerModule {}

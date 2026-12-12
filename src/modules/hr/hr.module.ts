import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PricingModule } from '../pricing/pricing.module';
import { HrHiringModule } from '../hr-hiring/hr-hiring.module';
import { HrLettersModule } from '../hr-letters/hr-letters.module';
import { HrReportsModule } from '../hr-reports/hr-reports.module';
import { HrTrainingModule } from '../hr-training/hr-training.module';
import { StaffModule } from '../staff/staff.module';
import { HrAuditInterceptor } from './hr-audit.interceptor';
import { HrChecklistService } from './hr-checklist.service';
import { HrController } from './hr.controller';
import { HrExitService } from './hr-exit.service';
import { HrExitsController } from './hr-exits.controller';
import { HrOverviewService } from './hr-overview.service';
import { HrPeopleController } from './hr-people.controller';
import { HrPeopleService } from './hr-people.service';
import { HrTodayService } from './hr-today.service';
import { STAFF_DOCUMENT_STORAGE, staffDocumentStorageFactory } from './staff-document.storage';

/** The HR console (HR wave 1c): the `hr` staff role's own routes. */
@Module({
  imports: [PrismaModule, PricingModule, StaffModule, HrTrainingModule, HrLettersModule, HrHiringModule, HrReportsModule],
  controllers: [HrController, HrPeopleController, HrExitsController],
  providers: [HrChecklistService, HrOverviewService, HrTodayService, HrPeopleService, HrAuditInterceptor, { provide: STAFF_DOCUMENT_STORAGE, useFactory: staffDocumentStorageFactory }, HrExitService],
})
export class HrModule {}

import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PricingModule } from '../pricing/pricing.module';
import { HrAuditInterceptor } from './hr-audit.interceptor';
import { HrChecklistService } from './hr-checklist.service';
import { HrController } from './hr.controller';
import { HrOverviewService } from './hr-overview.service';
import { HrPeopleController } from './hr-people.controller';
import { HrPeopleService } from './hr-people.service';
import { STAFF_DOCUMENT_STORAGE, staffDocumentStorageFactory } from './staff-document.storage';

/** The HR console (HR wave 1c): the `hr` staff role's own routes. */
@Module({
  imports: [PrismaModule, PricingModule],
  controllers: [HrController, HrPeopleController],
  providers: [HrChecklistService, HrOverviewService, HrPeopleService, HrAuditInterceptor, { provide: STAFF_DOCUMENT_STORAGE, useFactory: staffDocumentStorageFactory }],
})
export class HrModule {}

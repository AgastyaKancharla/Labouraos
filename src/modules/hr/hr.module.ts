import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { HrAuditInterceptor } from './hr-audit.interceptor';
import { HrController } from './hr.controller';
import { HrOverviewService } from './hr-overview.service';
import { HrPeopleController } from './hr-people.controller';
import { HrPeopleService } from './hr-people.service';
import { STAFF_DOCUMENT_STORAGE, staffDocumentStorageFactory } from './staff-document.storage';

/** The HR console (HR wave 1c): the `hr` staff role's own routes. */
@Module({
  imports: [PrismaModule],
  controllers: [HrController, HrPeopleController],
  providers: [HrOverviewService, HrPeopleService, HrAuditInterceptor, { provide: STAFF_DOCUMENT_STORAGE, useFactory: staffDocumentStorageFactory }],
})
export class HrModule {}

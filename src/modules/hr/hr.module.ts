import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { HrAuditInterceptor } from './hr-audit.interceptor';
import { HrController } from './hr.controller';
import { HrOverviewService } from './hr-overview.service';

/** The HR console (HR wave 1c): the `hr` staff role's own routes. */
@Module({
  imports: [PrismaModule],
  controllers: [HrController],
  providers: [HrOverviewService, HrAuditInterceptor],
})
export class HrModule {}

import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrDisciplineController } from './hr-discipline.controller';
import { HrDisciplineService } from './hr-discipline.service';
import { HrGrievanceController } from './hr-grievance.controller';
import { HrGrievanceService } from './hr-grievance.service';
import { PoshCommitteeController, PoshController } from './posh.controller';
import { PoshCommitteeGuard } from './posh-committee.guard';
import { PoshService } from './posh.service';

/** HR cases (plan PR 25-26): discipline, grievances and the restricted POSH case log. */
@Module({
  imports: [PrismaModule],
  controllers: [HrDisciplineController, HrGrievanceController, PoshController, PoshCommitteeController],
  providers: [HrDisciplineService, HrGrievanceService, PoshService, PoshCommitteeGuard, HrAuditInterceptor],
})
export class HrCasesModule {}

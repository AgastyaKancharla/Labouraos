import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrReportsController } from './hr-reports.controller';
import { HrReportsService } from './hr-reports.service';
import { HrRetentionService } from './hr-retention.service';

/**
 * HR reports (read-only counts for HR and the CEO) and the HR data retention sweep (plan PRs 27 and 28).
 * The sweep is run by `src/jobs/hr-retention.job.ts`.
 */
@Module({
  imports: [PrismaModule],
  controllers: [HrReportsController],
  providers: [HrReportsService, HrRetentionService, HrAuditInterceptor],
  exports: [HrRetentionService, HrReportsService],
})
export class HrReportsModule {}

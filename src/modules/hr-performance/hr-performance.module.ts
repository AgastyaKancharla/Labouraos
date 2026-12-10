import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrPerformanceController } from './hr-performance.controller';
import { HrPerformanceService } from './hr-performance.service';

/** Probation, reviews, improvement plans and the monthly scorecard view of the HR console (HR waves 5 and 6). */
@Module({
  imports: [PrismaModule],
  controllers: [HrPerformanceController],
  providers: [HrPerformanceService, HrAuditInterceptor],
})
export class HrPerformanceModule {}

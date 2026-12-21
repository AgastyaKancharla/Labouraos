import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrPerformanceController } from './hr-performance.controller';
import { HrPerformanceService } from './hr-performance.service';
import { TargetModule } from '../target/target.module';

/** Probation, reviews, improvement plans and the monthly scorecard view of the HR console (HR waves 5 and 6). */
@Module({
  // TargetModule: the call agent scorecard on the person's card (owner, 21 Dec 2026).
  imports: [PrismaModule, TargetModule],
  controllers: [HrPerformanceController],
  providers: [HrPerformanceService, HrAuditInterceptor],
})
export class HrPerformanceModule {}

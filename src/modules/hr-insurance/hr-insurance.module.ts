import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrClock } from '../hr-letters/hr-clock';
import { HrInsuranceController } from './hr-insurance.controller';
import { HrInsuranceService } from './hr-insurance.service';

/** Group accident insurance for staff (owner decision, 11 Dec 2026): the company policy and each person's cover. */
@Module({
  imports: [PrismaModule],
  controllers: [HrInsuranceController],
  providers: [HrInsuranceService, HrAuditInterceptor, HrClock],
})
export class HrInsuranceModule {}

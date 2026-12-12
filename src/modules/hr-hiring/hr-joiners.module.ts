import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { FinanceModule } from '../finance/finance.module';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { StaffModule } from '../staff/staff.module';
import { HrClock } from '../hr-letters/hr-clock';
import { HrJoinersController } from './hr-joiners.controller';
import { HrJoinersService } from './hr-joiners.service';

/**
 * "Create login" for HR. A module of its own, listed in `AppModule` after `StaffModule`, on purpose: importing the
 * staff module earlier would register its `/staff/:id` routes before `/staff/sessions` and shadow that route.
 */
@Module({
  imports: [PrismaModule, StaffModule, FinanceModule],
  controllers: [HrJoinersController],
  providers: [HrJoinersService, HrAuditInterceptor, HrClock],
})
export class HrJoinersModule {}

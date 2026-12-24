import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { AttendanceModule } from '../attendance/attendance.module';
import { PricingModule } from '../pricing/pricing.module';
import { ProfileStuckModule } from '../profile-stuck/profile-stuck.module';
import { ReportingScopeModule } from '../staff/reporting-scope.module';
import { TargetModule } from '../target/target.module';
import { StaffDayController } from './staff-day.controller';
import { StaffDayService } from './staff-day.service';

/** "Agent day" (owner, 21 Dec 2026): one agent, one date, the whole footprint, for the CEO, a Manager and a Team Lead. Read only. */
@Module({
  imports: [PrismaModule, AttendanceModule, PricingModule, ProfileStuckModule, ReportingScopeModule, TargetModule],
  controllers: [StaffDayController],
  providers: [StaffDayService],
})
export class StaffDayModule {}

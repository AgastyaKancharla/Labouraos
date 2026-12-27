import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../common/prisma/prisma.module';
import { AttendanceModule } from '../../attendance/attendance.module';
import { CeoScoreboardClock } from '../../ceo-scoreboard/ceo-scoreboard.clock';
import { CeoHomeStaffDayController } from './staff-day.controller';

/** CEO Home section 3 "Staff day": its providers are registered here, so sections never edit each other's files. */
@Module({
  imports: [PrismaModule, AttendanceModule],
  controllers: [CeoHomeStaffDayController],
  providers: [CeoScoreboardClock],
})
export class CeoHomeStaffDayModule {}

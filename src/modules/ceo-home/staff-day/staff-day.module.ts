import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../common/prisma/prisma.module';
import { CeoHomeStaffDayController } from './staff-day.controller';

/** CEO Home section 3 "Staff day": its providers are registered here, so sections never edit each other's files. */
@Module({
  imports: [PrismaModule],
  controllers: [CeoHomeStaffDayController],
})
export class CeoHomeStaffDayModule {}

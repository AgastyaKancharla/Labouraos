import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../common/prisma/prisma.module';
import { RuntimeSwitchModule } from '../../../common/runtime-switch/runtime-switch.module';
import { CeoScoreboardClock } from '../../ceo-scoreboard/ceo-scoreboard.clock';
import { CeoHomeQualityController } from './quality.controller';

/** CEO Home section 8 "Quality and system": its providers are registered here, so sections never edit each other's files. */
@Module({
  imports: [PrismaModule, RuntimeSwitchModule],
  controllers: [CeoHomeQualityController],
  providers: [CeoScoreboardClock],
})
export class CeoHomeQualityModule {}

import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../common/prisma/prisma.module';
import { CeoScoreboardClock } from '../../ceo-scoreboard/ceo-scoreboard.clock';
import { CeoHomeAgentsController } from './agents.controller';

/** CEO Home section 2 "Agents": its providers are registered here, so sections never edit each other's files. */
@Module({
  imports: [PrismaModule],
  controllers: [CeoHomeAgentsController],
  providers: [CeoScoreboardClock],
})
export class CeoHomeAgentsModule {}

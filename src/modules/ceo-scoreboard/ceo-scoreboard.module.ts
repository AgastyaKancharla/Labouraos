import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { CeoPortalModule } from '../ceo-portal/ceo-portal.module';
import { CeoScoreboardClock } from './ceo-scoreboard.clock';
import { CeoScoreboardController } from './ceo-scoreboard.controller';
import { CeoScoreboardService } from './ceo-scoreboard.service';

@Module({
  imports: [PrismaModule, CeoPortalModule],
  controllers: [CeoScoreboardController],
  providers: [CeoScoreboardService, CeoScoreboardClock],
})
export class CeoScoreboardModule {}

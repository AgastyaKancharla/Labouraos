import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PersonTimelineController } from './person-timeline.controller';
import { PersonTimelineService } from './person-timeline.service';

/** One page per job seeker and per business: everything that happened, newest first. Read only. */
@Module({
  imports: [PrismaModule],
  controllers: [PersonTimelineController],
  providers: [PersonTimelineService],
  exports: [PersonTimelineService],
})
export class PersonTimelineModule {}

import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { JobSeekerModule } from '../job-seeker/job-seeker.module';
import { MatchesModule } from '../matches/matches.module';
import { PayLinksModule } from '../pay-links/pay-links.module';
import { PersonTimelineModule } from '../person-timeline/person-timeline.module';
import { PricingModule } from '../pricing/pricing.module';
import { ProfileStuckModule } from '../profile-stuck/profile-stuck.module';
import { TradeModule } from '../trade/trade.module';
import { JobSeekerDetailsService } from './job-seeker-details.service';
import { ProfileJobSeekerController } from './profile-job-seeker.controller';
import { ProfileJobSeekerService } from './profile-job-seeker.service';

/** The one-page job seeker profile (owner, 28 Dec 2026): a read model over the existing services, and the detail edit. */
@Module({
  imports: [PrismaModule, AuditModule, PricingModule, TradeModule, JobSeekerModule, MatchesModule, PayLinksModule, PersonTimelineModule, ProfileStuckModule],
  controllers: [ProfileJobSeekerController],
  providers: [ProfileJobSeekerService, JobSeekerDetailsService],
})
export class ProfileJobSeekerModule {}

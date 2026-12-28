import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PricingModule } from '../pricing/pricing.module';
import { ScreensManagerModule } from '../screens-manager/screens-manager.module';
import { ScreensTeamLeadModule } from '../screens-team-lead/screens-team-lead.module';
import { JobSeekerListController } from './job-seeker-list.controller';
import { JobSeekerListService } from './job-seeker-list.service';

/** The one job seeker list (one-page rollout, 28 Dec 2026): `/lists/job-seekers`. No table; read-only. */
@Module({
  imports: [PrismaModule, AuditModule, PricingModule, ScreensManagerModule, ScreensTeamLeadModule],
  controllers: [JobSeekerListController],
  providers: [JobSeekerListService],
})
export class JobSeekerListModule {}

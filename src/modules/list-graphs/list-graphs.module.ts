import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { ScreensManagerModule } from '../screens-manager/screens-manager.module';
import { ScreensTeamLeadModule } from '../screens-team-lead/screens-team-lead.module';
import { CeoListGraphsController, ManagerListGraphsController, TeamLeadListGraphsController } from './list-graphs.controller';
import { ListGraphsService } from './list-graphs.service';

/** Graph strips on the Job Seekers and Businesses pages (owner, 23 Dec 2026). Read-only: no table, no write. */
@Module({
  imports: [PrismaModule, AuditModule, ScreensManagerModule, ScreensTeamLeadModule],
  controllers: [CeoListGraphsController, ManagerListGraphsController, TeamLeadListGraphsController],
  providers: [ListGraphsService],
})
export class ListGraphsModule {}

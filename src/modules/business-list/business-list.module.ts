import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PricingModule } from '../pricing/pricing.module';
import { ScreensManagerModule } from '../screens-manager/screens-manager.module';
import { ScreensTeamLeadModule } from '../screens-team-lead/screens-team-lead.module';
import { BusinessFactsService } from './business-facts.service';
import { BusinessListController } from './business-list.controller';
import { BusinessListService } from './business-list.service';

/** The Businesses list and the facts it shares with the one-page business profile. Read-only: no table. */
@Module({
  imports: [PrismaModule, AuditModule, PricingModule, ScreensManagerModule, ScreensTeamLeadModule],
  controllers: [BusinessListController],
  providers: [BusinessFactsService, BusinessListService],
  exports: [BusinessFactsService],
})
export class BusinessListModule {}

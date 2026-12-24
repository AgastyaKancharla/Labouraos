import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PricingModule } from '../pricing/pricing.module';
import { ReportingScopeModule } from '../staff/reporting-scope.module';
import { ConsentModule } from '../consent/consent.module';
import { MatchesController } from './matches.controller';
import { MatchesService } from './matches.service';
import { MatchesBookingService } from './matches-booking.service';
import { MatchesNeedsActionService } from './matches-needs-action.service';
import { PayGateModule } from '../pay-gates/pay-gate.module';

@Module({
  imports: [PrismaModule, PricingModule, ReportingScopeModule, ConsentModule, PayGateModule],
  controllers: [MatchesController],
  providers: [MatchesService, MatchesBookingService, MatchesNeedsActionService],
  exports: [MatchesService],
})
export class MatchesModule {}

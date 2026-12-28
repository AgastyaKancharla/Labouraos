import { AgentHomeService } from './agent-home.service';
import { MatchesModule } from '../matches/matches.module';
import { LegalModule } from '../legal/legal.module';
import { Module } from '@nestjs/common';
import { CeoPortalModule } from '../ceo-portal/ceo-portal.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PricingModule } from '../pricing/pricing.module';
import { AttendanceModule } from '../attendance/attendance.module';
import { CallModule } from '../call/call.module';
import { VacancyModule } from '../vacancy/vacancy.module';
import { TelephonyModule } from '../telephony/telephony.module';
import { TargetModule } from '../target/target.module';
import { SignupTrackerModule } from '../signup-tracker/signup-tracker.module';
import { CallWorkController, SearchController } from './call-work.controller';
import { CallWorkService } from './call-work.service';
import { CallWorkClock } from './call-work-clock';
import { SearchService } from './search.service';
import { CallPeopleService } from './call-people.service';
import { MatchmakerService } from './matchmaker.service';
import { VacancyBoardService } from './vacancy-board.service';
import { AuditModule } from '../../common/audit/audit.module';
import { ScreensFieldModule } from '../screens-field/screens-field.module';

/** Backend reads for the call agent console's daily-work screens, and the global search. */
@Module({
  imports: [PrismaModule, PricingModule, AttendanceModule, CallModule, VacancyModule, TelephonyModule, TargetModule, SignupTrackerModule, ScreensFieldModule, LegalModule, AuditModule, CeoPortalModule, MatchesModule],
  controllers: [CallWorkController, SearchController],
  providers: [AgentHomeService, CallWorkService, CallWorkClock, SearchService, CallPeopleService, MatchmakerService, VacancyBoardService],
  exports: [CallWorkService, SearchService, MatchmakerService],
})
export class ScreensCallAgentModule {}

import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { CallModule } from '../call/call.module';
import { ConsentModule } from '../consent/consent.module';
import { JobSeekerModule } from '../job-seeker/job-seeker.module';
import { MatchesModule } from '../matches/matches.module';
import { MessageModule } from '../message/message.module';
import { PayGateModule } from '../pay-gates/pay-gate.module';
import { PricingModule } from '../pricing/pricing.module';
import { ReportingScopeModule } from '../staff/reporting-scope.module';
import { VacancyModule } from '../vacancy/vacancy.module';
import { MatchActionsService } from './actions.service';
import { MatchAnswersService } from './answers.service';
import { DeskBoardService } from './desk-board.service';
import { DeskController } from './desk.controller';
import { MatchDeskService } from './desk.service';
import { ManualLinkService } from './manual-link.service';
import { MatchCallService } from './match-call.service';
import { MatchmakingController } from './matchmaking.controller';

@Module({
  imports: [PrismaModule, AuditModule, PricingModule, ReportingScopeModule, ConsentModule, MatchesModule, PayGateModule, CallModule, VacancyModule, JobSeekerModule, MessageModule],
  controllers: [DeskController, MatchmakingController],
  providers: [DeskBoardService, MatchDeskService, MatchAnswersService, MatchActionsService, MatchCallService, ManualLinkService],
  exports: [MatchCallService],
})
export class MatchmakingModule {}

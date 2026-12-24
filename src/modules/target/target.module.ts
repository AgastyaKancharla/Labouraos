import { ScorecardController, ScorecardTargetController } from './scorecard.controller';
import { CallScorecardMetricsService } from './call-scorecard-metrics.service';
import { ScorecardTargetService } from './scorecard-target.service';
import { ScorecardService } from './scorecard.service';
import { Module } from '@nestjs/common';
import { MissedCallRuleModule } from '../missed-call-rule/missed-call-rule.module';
import { TargetService } from './target.service';
import { CallAgentMetricsService } from './call-agent-metrics.service';
import { FieldAgentMetricsService } from './field-agent-metrics.service';
import { MoneyAtRiskService } from './money-at-risk.service';
import { TargetOverviewService } from './target-overview.service';
import { LeaderboardService } from './leaderboard.service';
import { TargetController } from './target.controller';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { AuditModule } from '../../common/audit/audit.module';
import { PricingModule } from '../pricing/pricing.module';
import { ReportingScopeModule } from '../staff/reporting-scope.module';
import { WorkingDaysModule } from '../attendance/working-days.module';
import { NotificationModule } from '../notification/notification.module';
import { BehindPaceBellsService } from './behind-pace-bells.service';

@Module({
  imports: [PrismaModule, AuditModule, PricingModule, ReportingScopeModule, WorkingDaysModule, NotificationModule, MissedCallRuleModule],
  controllers: [TargetController, ScorecardController, ScorecardTargetController],
  providers: [
    TargetService,
    CallAgentMetricsService,
    FieldAgentMetricsService,
    MoneyAtRiskService,
    TargetOverviewService,
    LeaderboardService,
    BehindPaceBellsService,
    ScorecardService,
    CallScorecardMetricsService,
    ScorecardTargetService,
  ],
  exports: [
    TargetService,
    CallAgentMetricsService,
    FieldAgentMetricsService,
    MoneyAtRiskService,
    TargetOverviewService,
    LeaderboardService,
    // Scorecard targets everywhere (owner, 21 Dec 2026): other screens read the call agent scorecard from here.
    ScorecardService,
    // Agent day (21 Dec 2026) counts one agent's chats for one day with the scorecard's own rules.
    CallScorecardMetricsService,
  ],
})
export class TargetModule {}

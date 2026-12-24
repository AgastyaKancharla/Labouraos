import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { ReachRuleService } from './reach-rule.service';

/** The missed-call rule engine (switch reach_rule). RuntimeSwitchModule is global. */
@Module({
  imports: [PrismaModule, AuditModule],
  providers: [ReachRuleService],
  exports: [ReachRuleService],
})
export class MissedCallRuleModule {}

import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { RuntimeSwitchModule } from '../../common/runtime-switch/runtime-switch.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { MessageModule } from '../message/message.module';
import { ContactOutcomeClock } from './contact-outcome.clock';
import { ContactOutcomeController } from './contact-outcome.controller';
import { ContactOutcomeReportService } from './contact-outcome-report.service';
import { ContactOutcomeService } from './contact-outcome.service';
import { FutureFollowUpService } from './future-follow-up.service';

@Module({
  imports: [PrismaModule, AuditModule, MessageModule, RuntimeSwitchModule],
  controllers: [ContactOutcomeController],
  providers: [ContactOutcomeService, ContactOutcomeReportService, FutureFollowUpService, ContactOutcomeClock],
  exports: [ContactOutcomeService, ContactOutcomeReportService, FutureFollowUpService, ContactOutcomeClock],
})
export class ContactOutcomeModule {}

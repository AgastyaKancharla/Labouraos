import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../common/prisma/prisma.module';
import { ContactOutcomeModule } from '../../contact-outcome/contact-outcome.module';
import { PricingModule } from '../../pricing/pricing.module';
import { ReportingScopeModule } from '../../staff/reporting-scope.module';
import { TelephonyModule } from '../../telephony/telephony.module';
import { WhatsAppInboxModule } from '../../whatsapp-inbox/whatsapp-inbox.module';
import { InboxItemsModule } from '../inbox-items.module';
import { InboxListService } from './inbox-list.service';
import { InboxPresenceService } from './inbox-presence.service';
import { InboxReadController } from './inbox-read.controller';
import { InboxScopeService } from './inbox-scope.service';
import { InboxTakeService } from './inbox-take.service';
import { InboxTimelineService } from './inbox-timeline.service';

/** Overnight build (21 Dec 2026): the Inbox read API for the agent screen. RuntimeSwitchModule is global. */
@Module({
  imports: [PrismaModule, ContactOutcomeModule, PricingModule, ReportingScopeModule, TelephonyModule, WhatsAppInboxModule, InboxItemsModule],
  controllers: [InboxReadController],
  providers: [InboxScopeService, InboxListService, InboxTimelineService, InboxTakeService, InboxPresenceService],
})
export class InboxReadModule {}

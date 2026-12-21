import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../common/prisma/prisma.module';
import { PricingModule } from '../../pricing/pricing.module';
import { TelephonyModule } from '../../telephony/telephony.module';
import { WhatsAppInboxModule } from '../../whatsapp-inbox/whatsapp-inbox.module';
import { InboxItemsModule } from '../inbox-items.module';
import { InboxAssignService } from './inbox-assign.service';

/** The one hand-out engine (21 Dec 2026), behind the `inbox_assign` switch (off by default). RuntimeSwitchModule is global. */
@Module({
  imports: [PrismaModule, PricingModule, TelephonyModule, WhatsAppInboxModule, InboxItemsModule],
  providers: [InboxAssignService],
  exports: [InboxAssignService],
})
export class InboxAssignModule {}

import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { AuditModule } from '../../common/audit/audit.module';
import { WhatsAppModule } from '../../common/whatsapp/whatsapp.module';
import { MessageModule } from '../message/message.module';
import { NotificationModule } from '../notification/notification.module';
import { ReportingScopeModule } from '../staff/reporting-scope.module';
import { ConsentModule } from '../consent/consent.module';
import { TelephonyModule } from '../telephony/telephony.module';
import { PricingModule } from '../pricing/pricing.module';
import { AttendanceModule } from '../attendance/attendance.module';
import { ContactOutcomeModule } from '../contact-outcome/contact-outcome.module';
import { PaymentModule } from '../payment/payment.module';
import { FirstHireModule } from '../first-hire/first-hire.module';
import { CallTabController } from './call-tab.controller';
import { CallTabService } from './call-tab.service';
import { LeadCallService } from './lead-call.service';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';
import { WhatsAppInboxService } from './whatsapp-inbox.service';
import { WhatsAppEventsService } from './whatsapp-events.service';
import { WhatsAppBotService } from './whatsapp-bot.service';
import { SalesBotHook } from './sales-bot.hook';
import { WhatsAppInboxController } from './whatsapp-inbox.controller';
import { InboxBoardController } from './inbox-board.controller';
import { InboxBoardService } from './inbox-board.service';
import { WhatsAppWebhookController } from './whatsapp-webhook.controller';
import { WhatsAppQuickRepliesController } from './whatsapp-quick-replies.controller';
import { WhatsAppQuickRepliesService } from './whatsapp-quick-replies.service';
import { WhatsAppLabelsController } from './whatsapp-labels.controller';
import { WhatsAppMediaController } from './whatsapp-media.controller';
import { WhatsAppMediaSendService } from './whatsapp-media-send.service';
import { WHATSAPP_MEDIA_STORAGE, whatsappMediaStorageFactory } from './whatsapp-media.storage';

/**
 * WhatsApp (Master Guide rev 202, 21 Nov): inbound conversations as tracked
 * leads (Cloud API webhook, assignment, the console's WhatsApp tab, Team Lead
 * and Manager bells), automatic event messages with SMS as fallback, and
 * "Send on WhatsApp" for links.
 */
@Module({
  imports: [PrismaModule, AuditModule, WhatsAppModule, MessageModule, NotificationModule, ReportingScopeModule, ConsentModule, TelephonyModule, PricingModule, AttendanceModule, ContactOutcomeModule, PaymentModule, FirstHireModule],
  controllers: [WhatsAppWebhookController, WhatsAppInboxController, InboxBoardController, CallTabController, WhatsAppQuickRepliesController, WhatsAppLabelsController, WhatsAppMediaController],
  providers: [WhatsAppInboxClock, InboxBoardService, WhatsAppInboxService, WhatsAppEventsService, WhatsAppBotService, SalesBotHook, LeadCallService, CallTabService, WhatsAppQuickRepliesService, WhatsAppMediaSendService, { provide: WHATSAPP_MEDIA_STORAGE, useFactory: whatsappMediaStorageFactory }],
  exports: [WhatsAppInboxClock, WhatsAppInboxService, WhatsAppEventsService, WhatsAppBotService, SalesBotHook, LeadCallService],
})
export class WhatsAppInboxModule {}

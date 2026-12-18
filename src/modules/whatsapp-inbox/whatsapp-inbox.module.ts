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
import { CallTabController } from './call-tab.controller';
import { CallTabService } from './call-tab.service';
import { LeadCallService } from './lead-call.service';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';
import { WhatsAppInboxService } from './whatsapp-inbox.service';
import { WhatsAppEventsService } from './whatsapp-events.service';
import { WhatsAppBotService } from './whatsapp-bot.service';
import { WhatsAppInboxController } from './whatsapp-inbox.controller';
import { WhatsAppWebhookController } from './whatsapp-webhook.controller';
import { WhatsAppQuickRepliesController } from './whatsapp-quick-replies.controller';
import { WhatsAppQuickRepliesService } from './whatsapp-quick-replies.service';
import { WhatsAppLabelsController } from './whatsapp-labels.controller';

/**
 * WhatsApp (Master Guide rev 202, 21 Nov): inbound conversations as tracked
 * leads (Cloud API webhook, assignment, the console's WhatsApp tab, Team Lead
 * and Manager bells), automatic event messages with SMS as fallback, and
 * "Send on WhatsApp" for links.
 */
@Module({
  imports: [PrismaModule, AuditModule, WhatsAppModule, MessageModule, NotificationModule, ReportingScopeModule, ConsentModule, TelephonyModule, PricingModule, AttendanceModule],
  controllers: [WhatsAppWebhookController, WhatsAppInboxController, CallTabController, WhatsAppQuickRepliesController, WhatsAppLabelsController],
  providers: [WhatsAppInboxClock, WhatsAppInboxService, WhatsAppEventsService, WhatsAppBotService, LeadCallService, CallTabService, WhatsAppQuickRepliesService],
  exports: [WhatsAppInboxClock, WhatsAppInboxService, WhatsAppEventsService, WhatsAppBotService, LeadCallService],
})
export class WhatsAppInboxModule {}

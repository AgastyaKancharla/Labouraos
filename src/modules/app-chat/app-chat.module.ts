import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { CustomerAuthModule } from '../../common/customer-auth/customer-auth.module';
import { RuntimeSwitchModule } from '../../common/runtime-switch/runtime-switch.module';
import { CustomerNotificationModule } from '../customer-notification/customer-notification.module';
import { PricingModule } from '../pricing/pricing.module';
import { ReportingScopeModule } from '../staff/reporting-scope.module';
import { AppAssistantService } from './app-assistant.service';
import { AppChatDeskController, CustomerChatController } from './app-chat.controller';
import { AppChatDeskService, AppChatService } from './app-chat.service';

/** The Contact page of the Laboura app: the assistant, live chat with the team, and the team's "App chats" page. */
@Module({
  imports: [PrismaModule, CustomerAuthModule, RuntimeSwitchModule, CustomerNotificationModule, PricingModule, ReportingScopeModule],
  controllers: [CustomerChatController, AppChatDeskController],
  providers: [AppAssistantService, AppChatService, AppChatDeskService],
})
export class AppChatModule {}

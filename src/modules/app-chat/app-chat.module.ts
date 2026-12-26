import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { CustomerAppModule } from '../customer-app/customer-app.module';
import { CustomerNotificationModule } from '../customer-notification/customer-notification.module';
import { ReportingScopeModule } from '../staff/reporting-scope.module';
import { AppChatAgentPicker } from './app-chat-agent-picker';
import { AppChatClock } from './app-chat.clock';
import { AppChatConsoleController } from './app-chat-console.controller';
import { AppChatConsoleService } from './app-chat-console.service';
import { AppChatController } from './app-chat.controller';
import { AppChatService } from './app-chat.service';
import { AppChatStore } from './app-chat-store';

/**
 * In-app live chat with a button bot first (owner, 21 Dec 2026; docs/plans/app-chat-2026-12-21.md):
 * the customer routes (/customer-api/v1/me/chat...) and the office console's "App chats" (/app-chat/...).
 * The bot uses the customer app's own services (Home, My jobs, Edit my details, Call me back, first hire).
 */
@Module({
  imports: [PrismaModule, CustomerAppModule, CustomerNotificationModule, ReportingScopeModule],
  controllers: [AppChatController, AppChatConsoleController],
  providers: [AppChatClock, AppChatAgentPicker, AppChatStore, AppChatService, AppChatConsoleService],
  exports: [AppChatStore],
})
export class AppChatModule {}

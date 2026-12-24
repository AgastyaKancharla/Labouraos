import { Module } from '@nestjs/common';
import { NotificationModule } from '../notification/notification.module';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TestModeLinkInterceptor } from '../../common/test-mode-link';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { WhatsAppModule } from '../../common/whatsapp/whatsapp.module';
import { MessageController } from './message.controller';
import { MessagingService } from './messaging.service';
import { MessageHealthController } from './message-health.controller';
import { MessageHealthService } from './message-health.service';
import { NoWhatsAppService } from './no-whatsapp.service';
import { MessageClock } from './message-clock';
import { MissedCallMessageService } from './missed-call-message.service';
import { TestOutboxController } from './test-outbox.controller';
import { TestOutboxService } from './test-outbox';
import { MockSmsProvider, OffSmsProvider, RealSmsProvider, SMS_PROVIDER } from './sms.provider';
import { PrismaService } from '../../common/prisma/prisma.service';
import { safeRecipientsActive } from '../../common/safe-recipients/safe-recipients';
import { SafeListSmsProvider } from '../../common/safe-recipients/safe-recipient-gates';

@Module({
  imports: [PrismaModule, WhatsAppModule, NotificationModule],
  controllers: [MessageController, MessageHealthController, TestOutboxController],
  providers: [
    MessagingService,
    MessageHealthService,
    NoWhatsAppService,
    MessageClock,
    MissedCallMessageService,
    TestOutboxService,
    // Test site only: answers carry the link an SMS would have carried (common/test-mode-link.ts).
    { provide: APP_INTERCEPTOR, useClass: TestModeLinkInterceptor },
    {
      provide: SMS_PROVIDER,
      inject: [{ token: PrismaService, optional: true }],
      useFactory: (prisma?: PrismaService) => {
        const mode = process.env.SMS_PROVIDER_MODE || 'mock';
        if (mode === 'mock') {
          return new MockSmsProvider();
        }
        if (mode === 'real') {
          // Test site safety list (TEST_SAFE_RECIPIENTS): real SMS only to listed numbers.
          return safeRecipientsActive() ? new SafeListSmsProvider(new RealSmsProvider(), prisma) : new RealSmsProvider();
        }
        if (mode === 'off') {
          return new OffSmsProvider();
        }
        throw new Error(`Unsupported SMS provider: ${mode}`);
      },
    },
  ],
  exports: [MessagingService, MissedCallMessageService, MessageClock, SMS_PROVIDER],
})
export class MessageModule {}

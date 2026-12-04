import { Module } from '@nestjs/common';
import { NotificationModule } from '../notification/notification.module';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TestModeLinkInterceptor } from '../../common/test-mode-link';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { WhatsAppModule } from '../../common/whatsapp/whatsapp.module';
import { MessageController } from './message.controller';
import { MessagingService } from './messaging.service';
import { NoWhatsAppService } from './no-whatsapp.service';
import { TestOutboxController } from './test-outbox.controller';
import { TestOutboxService } from './test-outbox';
import { MockSmsProvider, OffSmsProvider, RealSmsProvider, SMS_PROVIDER } from './sms.provider';

@Module({
  imports: [PrismaModule, WhatsAppModule, NotificationModule],
  controllers: [MessageController, TestOutboxController],
  providers: [
    MessagingService,
    NoWhatsAppService,
    TestOutboxService,
    // Test site only: answers carry the link an SMS would have carried (common/test-mode-link.ts).
    { provide: APP_INTERCEPTOR, useClass: TestModeLinkInterceptor },
    {
      provide: SMS_PROVIDER,
      useFactory: () => {
        const mode = process.env.SMS_PROVIDER_MODE || 'mock';
        if (mode === 'mock') {
          return new MockSmsProvider();
        }
        if (mode === 'real') {
          return new RealSmsProvider();
        }
        if (mode === 'off') {
          return new OffSmsProvider();
        }
        throw new Error(`Unsupported SMS provider: ${mode}`);
      },
    },
  ],
  exports: [MessagingService, SMS_PROVIDER],
})
export class MessageModule {}

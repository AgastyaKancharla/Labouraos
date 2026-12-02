import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { NotificationModule } from '../notification/notification.module';
import { ReviewFlagModule } from '../review-flag/review-flag.module';
import { WhatsAppHealthController } from './whatsapp-health.controller';
import { WhatsAppHealthService } from './whatsapp-health.service';

@Module({
  imports: [PrismaModule, NotificationModule, ReviewFlagModule],
  controllers: [WhatsAppHealthController],
  providers: [WhatsAppHealthService],
})
export class WhatsAppHealthModule {}

import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { RuntimeSwitchModule } from '../../common/runtime-switch/runtime-switch.module';
import { WhatsAppModule } from '../../common/whatsapp/whatsapp.module';
import { BusinessModule } from '../business/business.module';
import { ConsentModule } from '../consent/consent.module';
import { FirstHireModule } from '../first-hire/first-hire.module';
import { JobSeekerModule } from '../job-seeker/job-seeker.module';
import { NotificationModule } from '../notification/notification.module';
import { PaymentModule } from '../payment/payment.module';
import { PricingModule } from '../pricing/pricing.module';
import { WhatsAppInboxModule } from '../whatsapp-inbox/whatsapp-inbox.module';
import { SalesBotBrainService } from './sales-bot-brain.service';
import { SalesBotLessonsController } from './sales-bot-lessons.controller';
import { SalesBotLessonsService } from './sales-bot-lessons.service';
import { SalesBotPhotosController } from './sales-bot-photos.controller';
import { SalesBotPhotosService } from './sales-bot-photos.service';
import { SalesBotReviewController } from './sales-bot-review.controller';
import { SalesBotReviewService } from './sales-bot-review.service';
import { SalesBotController } from './sales-bot.controller';
import { SalesBotTileService } from './sales-bot-tile.service';
import { SalesBotService } from './sales-bot.service';

/** The WhatsApp sales bot (owner, 28 Dec 2026): off until the CEO turns the switch sales_bot. */
@Module({
  imports: [
    PrismaModule, AuditModule, RuntimeSwitchModule, WhatsAppModule, PricingModule, NotificationModule, ConsentModule, FirstHireModule, JobSeekerModule, BusinessModule,
    WhatsAppInboxModule, PaymentModule,
  ],
  controllers: [SalesBotController, SalesBotPhotosController, SalesBotReviewController, SalesBotLessonsController],
  providers: [SalesBotBrainService, SalesBotLessonsService, SalesBotPhotosService, SalesBotReviewService, SalesBotService, SalesBotTileService],
  exports: [SalesBotService],
})
export class SalesBotModule {}

import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { ContactOutcomeModule } from '../contact-outcome/contact-outcome.module';
import { InboxItemsController } from './inbox-items.controller';
import { InboxProjectorService } from './inbox-projector.service';
import { InboxShadowCheckService } from './inbox-shadow-check.service';

/** Overnight build (21 Dec 2026): InboxItem, one row per phone number, filled by a projector (shadow). RuntimeSwitchModule is global. */
@Module({
  imports: [PrismaModule, ContactOutcomeModule],
  controllers: [InboxItemsController],
  providers: [InboxProjectorService, InboxShadowCheckService],
  exports: [InboxProjectorService],
})
export class InboxItemsModule {}

import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { ContactHistoryController } from './contact-history.controller';
import { ContactHistoryService } from './contact-history.service';
import { ContactPeopleService } from './contact-people.service';

/** "Calls and chats": find anyone, and read everything that happened with them in one place. Read only. */
@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [ContactHistoryController],
  providers: [ContactHistoryService, ContactPeopleService],
})
export class ContactHistoryModule {}

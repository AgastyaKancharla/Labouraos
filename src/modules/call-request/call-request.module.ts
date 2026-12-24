import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { AuditModule } from '../../common/audit/audit.module';
import { ReportingScopeModule } from '../staff/reporting-scope.module';
import { WhatsAppInboxModule } from '../whatsapp-inbox/whatsapp-inbox.module';
import { CallRequestController } from './call-request.controller';
import { CallRequestService } from './call-request.service';

/** "Ask call team to ring" and the Call requests list (owner, 22 Dec 2026). */
@Module({
  imports: [PrismaModule, AuditModule, ReportingScopeModule, WhatsAppInboxModule],
  controllers: [CallRequestController],
  providers: [CallRequestService],
  exports: [CallRequestService],
})
export class CallRequestModule {}

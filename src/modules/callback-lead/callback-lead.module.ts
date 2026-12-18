import { Module } from '@nestjs/common';
import { CallbackLeadController } from './callback-lead.controller';
import { CallbackLeadService } from './callback-lead.service';

/** "Call back later" leads in the call agent console (owner, 19 Dec 2026). */
@Module({
  controllers: [CallbackLeadController],
  providers: [CallbackLeadService],
  exports: [CallbackLeadService],
})
export class CallbackLeadModule {}

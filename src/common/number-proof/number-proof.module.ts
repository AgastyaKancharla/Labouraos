import { Global, Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { NumberProofController } from './number-proof.controller';
import { NumberProofService } from './number-proof.service';
import { PagePassService } from './page-pass.service';

/** Number proof instead of codes (NO_CODE_PROOF). Global, like the other common services; nothing runs while the setting is off. */
@Global()
@Module({
  imports: [AuditModule],
  controllers: [NumberProofController],
  providers: [NumberProofService, PagePassService],
  exports: [NumberProofService, PagePassService],
})
export class NumberProofModule {}

import { Global, Module } from '@nestjs/common';
import { NumberProofService } from './number-proof.service';
import { PagePassService } from './page-pass.service';

/** Number proof instead of codes (NO_CODE_PROOF). Global, like the other common services; nothing runs while the setting is off. */
@Global()
@Module({
  providers: [NumberProofService, PagePassService],
  exports: [NumberProofService, PagePassService],
})
export class NumberProofModule {}

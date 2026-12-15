import { Global, Module } from '@nestjs/common';
import { PageGateService } from './page-gate.service';

/** The page gate of the link pages (NO_CODE_PROOF). Global, like the number-proof module it builds on. */
@Global()
@Module({
  providers: [PageGateService],
  exports: [PageGateService],
})
export class PageGateModule {}

import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PayGateService } from './pay-gate.service';

/** The pay gates (switch `pay_before_interview`). RuntimeSwitchModule is global. */
@Module({
  imports: [PrismaModule],
  providers: [PayGateService],
  exports: [PayGateService],
})
export class PayGateModule {}

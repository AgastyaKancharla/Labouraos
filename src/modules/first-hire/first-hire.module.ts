import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { AuditModule } from '../../common/audit/audit.module';
import { PricingModule } from '../pricing/pricing.module';
import { PaymentModule } from '../payment/payment.module';
import { ReviewFlagModule } from '../review-flag/review-flag.module';
import { MessageModule } from '../message/message.module';
import { FirstHireController } from './first-hire.controller';
import { FirstHireService } from './first-hire.service';

/** A business's first hire: ₹499 by default or 15% with the guarantee (owner, 1 Dec 2026). */
@Module({
  imports: [PrismaModule, AuditModule, PricingModule, PaymentModule, ReviewFlagModule, MessageModule],
  controllers: [FirstHireController],
  providers: [FirstHireService],
  exports: [FirstHireService],
})
export class FirstHireModule {}

import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PricingModule } from '../pricing/pricing.module';
import { PaymentModule } from '../payment/payment.module';
import { FirstHireModule } from '../first-hire/first-hire.module';
import { BusinessJourneyModule } from '../business-journey/business-journey.module';
import { ConsentModule } from '../consent/consent.module';
import { RegistrationStepsModule } from '../registration-steps/registration-steps.module';
import { PayLinksController } from './pay-links.controller';
import { PayLinksService } from './pay-links.service';

@Module({
  imports: [PrismaModule, PricingModule, PaymentModule, FirstHireModule, BusinessJourneyModule, ConsentModule, RegistrationStepsModule],
  controllers: [PayLinksController],
  providers: [PayLinksService],
  exports: [PayLinksService],
})
export class PayLinksModule {}

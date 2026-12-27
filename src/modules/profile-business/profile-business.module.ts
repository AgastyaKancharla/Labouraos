import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { BusinessJourneyModule } from '../business-journey/business-journey.module';
import { BusinessListModule } from '../business-list/business-list.module';
import { ConsentModule } from '../consent/consent.module';
import { FirstHireModule } from '../first-hire/first-hire.module';
import { PayLinksService } from '../pay-links/pay-links.service';
import { PaymentModule } from '../payment/payment.module';
import { PersonTimelineService } from '../person-timeline/person-timeline.service';
import { PricingModule } from '../pricing/pricing.module';
import { RegistrationStepsModule } from '../registration-steps/registration-steps.module';
import { ProfileBusinessController } from './profile-business.controller';
import { ProfileBusinessService } from './profile-business.service';

/**
 * The one-page business profile: read-only, composed from the person page's scope rule, the pay-links button rule (both
 * provided here as they are, they keep no state) and the Businesses list's facts.
 */
@Module({
  imports: [PrismaModule, BusinessListModule, PricingModule, PaymentModule, FirstHireModule, BusinessJourneyModule, ConsentModule, RegistrationStepsModule],
  controllers: [ProfileBusinessController],
  providers: [ProfileBusinessService, PersonTimelineService, PayLinksService],
})
export class ProfileBusinessModule {}

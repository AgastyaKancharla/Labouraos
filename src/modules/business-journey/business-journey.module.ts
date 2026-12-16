import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { OtpModule } from '../../common/otp/otp.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PublicLinkStoreModule } from '../../common/public-link-store.module';
import { BusinessOwnerCheckModule } from '../business/business-owner-check.module';
import { ConsentModule } from '../consent/consent.module';
import { FirstHireModule } from '../first-hire/first-hire.module';
import { PricingModule } from '../pricing/pricing.module';
import { VacancyModule } from '../vacancy/vacancy.module';
import { BusinessJourneyPublicController, BusinessJourneyStaffController } from './business-journey.controller';
import { BusinessJourneyService } from './business-journey.service';

/** One-link business onboarding (16 Dec 2026): the agreement link carries the whole journey. */
@Module({
  imports: [PrismaModule, AuditModule, OtpModule, PublicLinkStoreModule, BusinessOwnerCheckModule, ConsentModule, FirstHireModule, PricingModule, VacancyModule],
  controllers: [BusinessJourneyPublicController, BusinessJourneyStaffController],
  providers: [BusinessJourneyService],
  exports: [BusinessJourneyService],
})
export class BusinessJourneyModule {}

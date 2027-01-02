import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { AadhaarQrModule } from '../aadhaar-qr/aadhaar-qr.module';
import { BusinessVerificationModule } from '../business/business-verification.module';
import { ConsentModule } from '../consent/consent.module';
import { JobSeekerModule } from '../job-seeker/job-seeker.module';
import { RegistrationJourneyService } from '../job-seeker/registration-journey.service';
import { LegalModule } from '../legal/legal.module';
import { PaymentModule } from '../payment/payment.module';
import { PricingModule } from '../pricing/pricing.module';
import { RegistrationStepsModule } from '../registration-steps/registration-steps.module';
import { AppApplyService } from './app-apply.service';
import { AppLegalService } from './app-legal.service';
import { AppPermissionsService } from './app-permissions.service';
import { AppPhotoService } from './app-photo.service';

/** What both the app's lists and its interviews need from the new app: permissions, texts, photos, the fee before applying (§30). */
@Module({
  imports: [PrismaModule, AuditModule, ConsentModule, LegalModule, PricingModule, PaymentModule, JobSeekerModule, AadhaarQrModule, BusinessVerificationModule, RegistrationStepsModule],
  providers: [AppPermissionsService, AppLegalService, AppPhotoService, AppApplyService, RegistrationJourneyService],
  exports: [AppPermissionsService, AppLegalService, AppPhotoService, AppApplyService],
})
export class AppBlueCoreModule {}

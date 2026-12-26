import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { CustomerAccountController } from './customer-account.controller';
import { CustomerAccountService } from './customer-account.service';
import { CustomerAuthController } from './customer-auth.controller';
import { CustomerLinkingService } from './customer-linking.service';
import { CustomerOtpLimiter } from './customer-otp-limiter.service';
import { CustomerSignInService } from './customer-sign-in.service';
import { CustomerPinService } from './customer-pin.service';
import { AppInstallService } from './app-install.service';
import { CustomerPinStaffController } from './customer-pin-staff.controller';
import { AppleIdTokenVerifier, GoogleIdTokenVerifier } from './google-id-token.verifier';
import { HUMAN_CHECK_PROVIDER, humanCheckProviderFactory } from './human-check.provider';

/**
 * Customer app: sign-in (mobile + OTP, Google), sessions, account linking,
 * profiles and the account itself. Agent A owns this folder.
 */
@Module({
  imports: [PrismaModule],
  controllers: [CustomerAuthController, CustomerAccountController, CustomerPinStaffController],
  providers: [
    CustomerAccountService, CustomerSignInService, CustomerPinService, CustomerLinkingService, AppInstallService, CustomerOtpLimiter, GoogleIdTokenVerifier, AppleIdTokenVerifier,
    { provide: HUMAN_CHECK_PROVIDER, useFactory: humanCheckProviderFactory },
  ],
  exports: [CustomerAccountService, CustomerSignInService, CustomerPinService, CustomerLinkingService],
})
export class CustomerAccountModule {}

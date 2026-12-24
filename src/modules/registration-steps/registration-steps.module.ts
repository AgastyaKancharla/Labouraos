import { Global, Module } from '@nestjs/common';
import { RegistrationStepsPolicy } from './registration-steps.policy';

/** Owner, 21 Dec 2026: one place that says whether a link still asks for the selfie and ID check. */
@Global()
@Module({
  providers: [RegistrationStepsPolicy],
  exports: [RegistrationStepsPolicy],
})
export class RegistrationStepsModule {}

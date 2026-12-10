import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrClock } from './hr-clock';
import { HrLettersController } from './hr-letters.controller';
import { HrLettersSeedService } from './hr-letters-seed.service';
import { HrLettersService } from './hr-letters.service';
import { HrPersonLettersController } from './hr-person-letters.controller';
import { HrPoliciesService } from './hr-policies.service';
import { STAFF_LETTER_STORAGE, staffLetterStorageFactory } from './letter.storage';

/** HR wave 3: the letters engine and the policy sign-off. Routes under /hr, for the HR role and the CEO. */
@Module({
  imports: [PrismaModule],
  controllers: [HrLettersController, HrPersonLettersController],
  providers: [HrLettersService, HrPoliciesService, HrLettersSeedService, HrClock, HrAuditInterceptor, { provide: STAFF_LETTER_STORAGE, useFactory: staffLetterStorageFactory }],
  /** The onboarding checklist reads `HrPoliciesService.signOffSummary` from here. */
  exports: [HrPoliciesService],
})
export class HrLettersModule {}

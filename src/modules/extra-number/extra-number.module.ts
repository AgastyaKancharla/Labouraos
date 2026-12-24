import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { BusinessJourneyModule } from '../business-journey/business-journey.module';
import { ConsentModule } from '../consent/consent.module';
import { FirstHireModule } from '../first-hire/first-hire.module';
import { BusinessExtraNumberController, JobSeekerExtraNumberController } from './extra-number.controller';
import { ExtraNumberService } from './extra-number.service';

/** Extra numbers on a business or job seeker, and "send to another number" (owner, 21 Dec 2026). */
@Module({
  imports: [PrismaModule, AuditModule, ConsentModule, FirstHireModule, BusinessJourneyModule],
  controllers: [BusinessExtraNumberController, JobSeekerExtraNumberController],
  providers: [ExtraNumberService],
  exports: [ExtraNumberService],
})
export class ExtraNumberModule {}

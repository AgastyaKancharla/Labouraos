import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrClock } from '../hr-letters/hr-clock';
import { PricingModule } from '../pricing/pricing.module';
import { HrCertificationController } from './hr-certification.controller';
import { HrCertificationService } from './hr-certification.service';
import { HrTrainingSeedService } from './hr-training-seed.service';
import { HrTrainingController } from './hr-training.controller';
import { HrTrainingService } from './hr-training.service';

/** Training and certification for the HR console: courses, assignments, scores, certificate expiry and the week-1 certification. */
@Module({
  imports: [PrismaModule, PricingModule],
  controllers: [HrTrainingController, HrCertificationController],
  providers: [HrTrainingService, HrCertificationService, HrTrainingSeedService, HrClock, HrAuditInterceptor],
  exports: [HrCertificationService, HrTrainingService],
})
export class HrTrainingModule {}

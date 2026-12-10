import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrTrainingController } from './hr-training.controller';
import { HrTrainingService } from './hr-training.service';

/** Training and certification for the HR console: courses, assignments, scores and certificate expiry. */
@Module({
  imports: [PrismaModule],
  controllers: [HrTrainingController],
  providers: [HrTrainingService, HrAuditInterceptor],
})
export class HrTrainingModule {}

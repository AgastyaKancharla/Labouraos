import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrHiringController } from './hr-hiring.controller';
import { HrHiringService } from './hr-hiring.service';

/** The hiring pipeline of the HR console (HR wave 4): openings, candidates, interview rounds. */
@Module({
  imports: [PrismaModule],
  controllers: [HrHiringController],
  providers: [HrHiringService, HrAuditInterceptor],
  /** HR Today reads `pipelineCounts()`. */
  exports: [HrHiringService],
})
export class HrHiringModule {}

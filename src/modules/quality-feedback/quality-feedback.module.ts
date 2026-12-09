import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { AttendanceModule } from '../attendance/attendance.module';
import { MyQualityController } from './my-quality.controller';
import { MyQualityService } from './my-quality.service';

/** Audit feedback to agents (9 Dec 2026 plan): what an agent sees of the audits of his own calls. */
@Module({
  imports: [PrismaModule, AuditModule, AttendanceModule],
  controllers: [MyQualityController],
  providers: [MyQualityService],
  exports: [MyQualityService],
})
export class QualityFeedbackModule {}

import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { CallModule } from '../call/call.module';
import { ConsentModule } from '../consent/consent.module';
import { ReportingScopeModule } from '../staff/reporting-scope.module';
import { VacancyMarksController } from './vacancy-marks.controller';
import { VacancyMarksService } from './vacancy-marks.service';

@Module({
  imports: [PrismaModule, AuditModule, ConsentModule, ReportingScopeModule, CallModule],
  controllers: [VacancyMarksController],
  providers: [VacancyMarksService],
  exports: [VacancyMarksService],
})
export class VacancyMarksModule {}

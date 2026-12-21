import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { ReportingScopeModule } from '../staff/reporting-scope.module';
import { ContactSummaryController } from './contact-summary.controller';
import { ContactSummaryService } from './contact-summary.service';

@Module({
  imports: [PrismaModule, ReportingScopeModule],
  controllers: [ContactSummaryController],
  providers: [ContactSummaryService],
})
export class ContactSummaryModule {}

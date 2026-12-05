import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ListExportAuditInterceptor } from './export-audit';
import { AuditService } from './audit.service';
import { AuditInterceptor } from './audit.interceptor';
import { AuditController } from './audit.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { IdModule } from '../id/id.module';
import { ReportingScopeModule } from '../../modules/staff/reporting-scope.module';

@Global()
@Module({
  imports: [PrismaModule, IdModule, ReportingScopeModule],
  controllers: [AuditController],
  // Every list download (a page of 500+ rows) is audit-logged by the server (export-audit.ts).
  providers: [AuditService, AuditInterceptor, { provide: APP_INTERCEPTOR, useClass: ListExportAuditInterceptor }],
  exports: [AuditService, AuditInterceptor],
})
export class AuditModule {}

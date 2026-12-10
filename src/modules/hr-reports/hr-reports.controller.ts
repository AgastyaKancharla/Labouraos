import { Controller, Get, Param, Query, Req, Res, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrReportsService } from './hr-reports.service';

type AuthedRequest = Request & { user: JwtPayload };

/**
 * HR-Reports (plan PR 27). HR and the CEO only; read-only; counts and percentages, never a name, a salary,
 * money or a customer. Every route is audited by `HrAuditInterceptor` (reads too) and every CSV download
 * also writes its own row (report, month, row count). `?month=2026-12` picks the month (default: this one).
 */
@Controller('hr/reports')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('hr', 'ceo')
@UseInterceptors(PiiMaskingInterceptor, HrAuditInterceptor)
export class HrReportsController {
  constructor(private readonly reports: HrReportsService) {}

  /** Everything on the HR-Reports screen in one answer. */
  @Get('summary')
  @RequireRoles('hr', 'ceo')
  summary(@Query('month') month?: string) {
    const now = new Date();
    return this.reports.summary(this.reports.resolveMonth(month, now), now);
  }

  @Get('headcount')
  @RequireRoles('hr', 'ceo')
  headcount() {
    return this.reports.headcount(new Date());
  }

  /** Joiners, leavers and attrition % for the 12 months ending at `month`. */
  @Get('movement')
  @RequireRoles('hr', 'ceo')
  movement(@Query('month') month?: string) {
    return this.reports.movement(this.reports.resolveMonth(month, new Date()));
  }

  @Get('absenteeism')
  @RequireRoles('hr', 'ceo')
  absenteeism(@Query('month') month?: string) {
    return this.reports.absenteeism(this.reports.resolveMonth(month, new Date()));
  }

  @Get('leave')
  @RequireRoles('hr', 'ceo')
  leave(@Query('month') month?: string) {
    return this.reports.leave(this.reports.resolveMonth(month, new Date()));
  }

  @Get('documents')
  @RequireRoles('hr', 'ceo')
  documents() {
    return this.reports.documents();
  }

  @Get('tenure')
  @RequireRoles('hr', 'ceo')
  tenure(@Query('month') month?: string) {
    const now = new Date();
    return this.reports.tenure(this.reports.resolveMonth(month, now), now);
  }

  /** A report as a CSV file (HR and the CEO only; audited; never cached). */
  @Get('csv/:report')
  @RequireRoles('hr', 'ceo')
  async csv(@Param('report') report: string, @Query('month') month: string | undefined, @Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    const file = await this.reports.download(report, month, new Date(), { id: req.user.sub, role: req.user.role });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    return file.body;
  }
}

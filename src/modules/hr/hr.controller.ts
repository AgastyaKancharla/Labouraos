import { Controller, Get, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { HrAuditInterceptor } from './hr-audit.interceptor';
import { HrChecklistService } from './hr-checklist.service';
import { HrOverviewService } from './hr-overview.service';
import { HrTodayService } from './hr-today.service';

/**
 * The HR console (HR wave 1c, plan section 4): staff records only. The HR role and the CEO may use it;
 * every other role gets 403. Routes here never touch job seekers, businesses, placements or money, and
 * every one is audited by `HrAuditInterceptor` (reads too). Phones are masked by the default-deny rule.
 *
 * NB: "hr" is also a business-contact role in the customer app (`CUSTOMER_BUSINESS_ROLES`); that is a
 * separate sign-in realm and never reaches this controller.
 */
@Controller('hr')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('hr', 'ceo')
@UseInterceptors(PiiMaskingInterceptor, HrAuditInterceptor)
export class HrController {
  constructor(
    private readonly overview: HrOverviewService,
    private readonly checklists: HrChecklistService,
    private readonly todayPage: HrTodayService,
  ) {}

  /** HR-Home: counts only. */
  @Get('overview')
  @RequireRoles('hr', 'ceo')
  home() {
    return this.overview.overview(new Date());
  }

  /** HR Today: the action-first landing page in one call (names and dates, never money). `/hr/overview` stays as the fallback. */
  @Get('today')
  @RequireRoles('hr', 'ceo')
  today(@Req() req: Request & { user: JwtPayload }) {
    return this.todayPage.today(new Date(), { id: req.user.sub, role: req.user.role });
  }

  /** HR-Onboarding and the exit board: everyone with an open step, `?list=onboarding|exit` (default onboarding). */
  @Get('checklists')
  @RequireRoles('hr', 'ceo')
  board(@Query('list') list?: string) {
    return this.checklists.board(list ?? 'onboarding', new Date());
  }
}

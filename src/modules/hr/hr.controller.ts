import { Controller, Get, UseGuards, UseInterceptors } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { HrAuditInterceptor } from './hr-audit.interceptor';
import { HrOverviewService } from './hr-overview.service';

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
  constructor(private readonly overview: HrOverviewService) {}

  /** HR-Home: counts only. */
  @Get('overview')
  @RequireRoles('hr', 'ceo')
  home() {
    return this.overview.overview(new Date());
  }
}

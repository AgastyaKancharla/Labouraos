import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { CustomerPinService } from './customer-pin.service';

type Authed = Request & { user: JwtPayload };

/**
 * Forgot PIN (owner, 10 Dec 2026): the person calls or WhatsApps Laboura; a Team
 * Lead, Manager or the CEO checks it is them and opens a 30-minute window in which
 * that number sets a new PIN in the app (every other phone is then signed out).
 * Also used for a number that has profiles from before PIN sign-in. Audited with
 * the reason; the answer carries no personal data.
 */
@Controller('customer-accounts')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('team_lead', 'manager', 'ceo')
export class CustomerPinStaffController {
  constructor(private readonly pin: CustomerPinService) {}

  @Post('pin-reset')
  @HttpCode(200)
  @RequireRoles('team_lead', 'manager', 'ceo')
  allowReset(@Req() req: Authed, @Body() body: { phone?: unknown; reason?: unknown }) {
    return this.pin.allowPinReset({ id: req.user.sub, role: String(req.user.role) }, body ?? {});
  }

  /**
   * "Connect to the app" (owner's call, 25 Dec 2026): after checking on a call that the number is the
   * person's, joins the records the office made with that number to their app account and lets them set
   * a new PIN in the next 30 minutes. The answer carries the records' codes, nothing personal.
   */
  @Post('connect-records')
  @HttpCode(200)
  @RequireRoles('team_lead', 'manager', 'ceo')
  connectRecords(@Req() req: Authed, @Body() body: { phone?: unknown; reason?: unknown }) {
    return this.pin.connectOfficeRecords({ id: req.user.sub, role: String(req.user.role) }, body ?? {});
  }
}

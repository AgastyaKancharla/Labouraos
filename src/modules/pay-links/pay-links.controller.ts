import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { LINK_SENDING_ROLES } from '../message/link-channel';
import { PayLinksService } from './pay-links.service';

type Authed = Request & { user: JwtPayload };

/** Which link buttons a record shows (owner, 28 Dec 2026). A link's own amount, never a total; a Manager gets no amount. */
@Controller()
@UseGuards(JwtAuthGuard, RbacGuard)
export class PayLinksController {
  constructor(private readonly payLinks: PayLinksService) {}

  @Get('job-seekers/:id/pay-links')
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('job_seeker', 'read')
  jobSeeker(@Param('id') id: string, @Req() req: Authed) {
    return this.payLinks.jobSeeker(id, { id: req.user.sub, role: req.user.role });
  }

  @Get('businesses/:id/pay-links')
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('business', 'read')
  business(@Param('id') id: string, @Req() req: Authed) {
    return this.payLinks.business(id, { id: req.user.sub, role: req.user.role });
  }
}

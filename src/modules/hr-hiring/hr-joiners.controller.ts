import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrJoinersService } from './hr-joiners.service';

type AuthedRequest = Request & { user: JwtPayload };

/**
 * "Create login" (10 Dec 2026). HR and the CEO. Only the CEO approves (and so sets the pay); HR never sees an amount.
 * Every route is audited by `HrAuditInterceptor`.
 */
@Controller('hr/joiners')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('hr', 'ceo')
@UseInterceptors(PiiMaskingInterceptor, HrAuditInterceptor)
export class HrJoinersController {
  constructor(private readonly joiners: HrJoinersService) {}

  private actor(req: AuthedRequest) {
    return { id: req.user.sub, role: req.user.role };
  }

  @Get()
  @RequireRoles('hr', 'ceo')
  list(@Req() req: AuthedRequest, @Query('status') status?: string) {
    return this.joiners.list(this.actor(req), status);
  }

  @Post()
  @RequireRoles('hr', 'ceo')
  request(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.joiners.request(body, this.actor(req));
  }

  @Get('confirmed-pay-due')
  @RequireRoles('ceo')
  confirmedPayDue(@Req() req: AuthedRequest) {
    return this.joiners.confirmedPayDue(this.actor(req));
  }

  @Post(':id/apply-confirmed-pay')
  @RequireRoles('ceo')
  applyConfirmedPay(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.joiners.applyConfirmedPay(id, body, this.actor(req));
  }

  @Post(':id/approve')
  @RequireRoles('ceo')
  approve(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.joiners.approve(id, body, this.actor(req));
  }

  @Post(':id/reject')
  @RequireRoles('ceo')
  reject(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.joiners.reject(id, this.actor(req));
  }

  @Post(':id/cancel')
  @RequireRoles('hr', 'ceo')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.joiners.cancel(id, this.actor(req));
  }

  @Post(':id/create-login')
  @RequireRoles('hr', 'ceo')
  createLogin(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.joiners.createLogin(id, this.actor(req), new Date());
  }
}

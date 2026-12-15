import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { JOINER_PAY_ANSWER } from '../../common/rbac/money-visibility';
import { queryText } from '../../common/http/plain-query';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrJoinersService } from './hr-joiners.service';

type AuthedRequest = Request & { user: JwtPayload };

/**
 * HR onboards end to end (owner decision, 12 Dec 2026): HR and the CEO save a joiner with the boss and the pay, set or
 * change the pay, and make the login. Nothing waits for the CEO. Only turning a request down (`reject`) is the CEO's.
 * HR sees the joiner's two pay figures on these routes only (`JOINER_PAY_ANSWER`); the rest of the money stays hidden from HR.
 * Every route is audited by `HrAuditInterceptor`.
 */
@Controller('hr/joiners')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('hr', 'ceo')
@UseInterceptors(PiiMaskingInterceptor, HrAuditInterceptor)
export class HrJoinersController {
  constructor(private readonly joiners: HrJoinersService) {}

  private actor(req: AuthedRequest) {
    return { id: req.user.sub, role: req.user.role, email: req.user.email, code: req.user.code };
  }

  /** The answer is joiner rows: their two pay figures reach HR (see `JOINER_PAY_ANSWER`). */
  private payAnswer(req: AuthedRequest) {
    (req as unknown as Record<string, unknown>)[JOINER_PAY_ANSWER] = true;
  }

  @Get()
  @RequireRoles('hr', 'ceo')
  list(@Req() req: AuthedRequest, @Query('status') status?: string) {
    this.payAnswer(req);
    return this.joiners.list(this.actor(req), queryText(status, 'status'));
  }

  /** The boss picker: who a joiner of this role can report to. */
  @Get('bosses')
  @RequireRoles('hr', 'ceo')
  bosses(@Req() req: AuthedRequest, @Query('role') role?: string) {
    return this.joiners.bosses(queryText(role, 'role'), this.actor(req));
  }

  @Post()
  @RequireRoles('hr', 'ceo')
  request(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    this.payAnswer(req);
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

  /** Set or change the pay (HR or the CEO, the last write wins) until the login is made. */
  @Post(':id/approve')
  @RequireRoles('hr', 'ceo')
  approve(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    this.payAnswer(req);
    return this.joiners.setPay(id, body, this.actor(req));
  }

  @Post(':id/reject')
  @RequireRoles('ceo')
  reject(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    this.payAnswer(req);
    return this.joiners.reject(id, this.actor(req));
  }

  @Post(':id/cancel')
  @RequireRoles('hr', 'ceo')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    this.payAnswer(req);
    return this.joiners.cancel(id, this.actor(req));
  }

  @Post(':id/create-login')
  @RequireRoles('hr', 'ceo')
  @Header('Cache-Control', 'no-store')
  createLogin(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.joiners.createLogin(id, this.actor(req), new Date());
  }

  /** A new temporary password for a joiner who has not signed in yet (HR or the CEO). Shown once, never cached. */
  @Post(':id/new-temp-password')
  @RequireRoles('hr', 'ceo')
  @Header('Cache-Control', 'no-store')
  newTempPassword(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.joiners.newTempPassword(id, this.actor(req), new Date());
  }
}

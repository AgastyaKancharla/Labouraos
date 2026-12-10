import { Body, Controller, Get, Param, Post, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { ComplaintsService, LOG_ROLES } from './complaints.service';

type AuthedRequest = Request & { user: JwtPayload };
const actor = (req: AuthedRequest) => ({ id: req.user.sub, role: req.user.role });

/**
 * Complaints (10 Dec 2026). Everyone who works here may log one and read the ones they logged; the Team Lead,
 * Manager, Finance, HR and the CEO see and work the ones routed to them (the service checks each complaint).
 * The report is the CEO's.
 */
@Controller('complaints')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class ComplaintsController {
  constructor(private readonly complaints: ComplaintsService) {}

  @Get()
  @RequireRoles(...(LOG_ROLES as ['ceo']))
  list(@Req() req: AuthedRequest, @Query('status') status?: string, @Query('routedTo') routedTo?: string, @Query('q') q?: string) {
    return this.complaints.list(actor(req), { status, routedTo, q });
  }

  @Get('summary')
  @RequireRoles(...(LOG_ROLES as ['ceo']))
  summary(@Req() req: AuthedRequest) {
    return this.complaints.summary(actor(req));
  }

  @Get('report')
  @RequireRoles('ceo')
  report(@Req() req: AuthedRequest, @Query('month') month?: string) {
    return this.complaints.report(actor(req), month);
  }

  @Post()
  @RequireRoles(...(LOG_ROLES as ['ceo']))
  log(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.complaints.log(actor(req), body);
  }

  @Get(':id')
  @RequireRoles(...(LOG_ROLES as ['ceo']))
  detail(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.complaints.detail(id, actor(req));
  }

  @Post(':id/acknowledge')
  @RequireRoles('team_lead', 'manager', 'finance', 'hr', 'ceo')
  acknowledge(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.complaints.acknowledge(id, actor(req));
  }

  @Post(':id/note')
  @RequireRoles('team_lead', 'manager', 'finance', 'hr', 'ceo')
  note(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: { note?: unknown }) {
    return this.complaints.note(id, actor(req), body);
  }

  @Post(':id/status')
  @RequireRoles('team_lead', 'manager', 'finance', 'hr', 'ceo')
  status(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: { status?: unknown; note?: unknown }) {
    return this.complaints.setStatus(id, actor(req), body);
  }

  @Post(':id/resolve')
  @RequireRoles('team_lead', 'manager', 'finance', 'hr', 'ceo')
  resolve(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: { outcome?: unknown }) {
    return this.complaints.resolve(id, actor(req), body);
  }

  @Post(':id/close')
  @RequireRoles('team_lead', 'manager', 'finance', 'hr', 'ceo')
  close(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.complaints.close(id, actor(req));
  }

  @Post(':id/reopen')
  @RequireRoles(...(LOG_ROLES as ['ceo']))
  reopen(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: { note?: unknown }) {
    return this.complaints.reopen(id, actor(req), body);
  }

  @Post(':id/reroute')
  @RequireRoles('team_lead', 'manager', 'finance', 'hr', 'ceo')
  reroute(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: { to?: unknown; note?: unknown }) {
    return this.complaints.reroute(id, actor(req), body);
  }
}

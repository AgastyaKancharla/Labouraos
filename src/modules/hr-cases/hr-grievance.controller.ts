import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { queryText } from '../../common/http/plain-query';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrGrievanceService } from './hr-grievance.service';

type AuthedRequest = Request & { user: JwtPayload };
const actorOf = (req: AuthedRequest) => ({ id: req.user.sub, role: req.user.role });

/** HR-Grievances (plan PR 26). HR and the CEO only; the service hides a complaint from the person it is about and from their line. */
@Controller('hr/grievances')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('hr', 'ceo')
@UseInterceptors(PiiMaskingInterceptor, HrAuditInterceptor)
export class HrGrievanceController {
  constructor(private readonly grievances: HrGrievanceService) {}

  @Get()
  @RequireRoles('hr', 'ceo')
  list(@Req() req: AuthedRequest, @Query('status') status?: unknown) {
    return this.grievances.list(actorOf(req), { status: queryText(status, 'status') }, new Date());
  }

  @Get(':id')
  @RequireRoles('hr', 'ceo')
  one(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.grievances.get(actorOf(req), id, new Date());
  }

  @Post()
  @RequireRoles('hr', 'ceo')
  raise(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.grievances.raise(actorOf(req), body, new Date());
  }

  @Post(':id/start')
  @RequireRoles('hr', 'ceo')
  start(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.grievances.start(actorOf(req), id, new Date());
  }

  @Post(':id/close')
  @RequireRoles('hr', 'ceo')
  close(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.grievances.close(actorOf(req), id, body, new Date());
  }
}

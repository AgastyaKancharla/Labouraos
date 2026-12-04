import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { InterviewChangeService } from './interview-change.service';

type AuthenticatedRequest = Request & { user: JwtPayload };

/**
 * 4 Dec 2026 (owner): "Change time" and "Cancel interview". The guard lets the five staff roles
 * in; who may change which interview, and when, is checked by InterviewChangeService on every
 * request (docs/api/phase-15.md).
 */
@Controller('interviews')
@UseGuards(JwtAuthGuard, RbacGuard)
export class InterviewChangeController {
  constructor(private readonly changes: InterviewChangeService) {}

  @Get(':id/change-options')
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  options(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.changes.options({ id: req.user.sub, role: req.user.role }, id);
  }

  @Post(':id/reschedule')
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  reschedule(
    @Param('id') id: string,
    @Body() body: { date?: string; time?: string; type?: string; askedBy?: string; reason?: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.changes.reschedule({ id: req.user.sub, role: req.user.role }, id, body ?? {});
  }

  @Post(':id/cancel')
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  cancel(@Param('id') id: string, @Body() body: { reason?: string; note?: string }, @Req() req: AuthenticatedRequest) {
    return this.changes.cancel({ id: req.user.sub, role: req.user.role }, id, body ?? {});
  }
}

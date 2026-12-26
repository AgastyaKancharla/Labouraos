import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { ProfileDeletionService } from './profile-deletion.service';

type AuthedRequest = Request & { user: JwtPayload };

/**
 * "Delete profile" / "Ask to delete" (owner, 26 Dec 2026). The record routes sit under /job-seekers/:id and
 * /businesses/:id so the same team and tree checks as every other route on that record apply (a Team Lead reaches
 * only his own team's records, a Manager only his own tree). The queue routes are the CEO's.
 * Direct deletion stays POST /job-seekers/:id/erase and POST /businesses/:id/erase (CEO, Manager).
 */
@Controller()
@UseGuards(JwtAuthGuard, RbacGuard)
export class ProfileDeletionController {
  constructor(private readonly service: ProfileDeletionService) {}

  /** Why this profile cannot be deleted now (empty list: it can), in plain words. */
  @Get('job-seekers/:id/erase-check')
  @RequireRoles('ceo', 'manager', 'team_lead', 'call_agent', 'field_agent')
  @RequirePermission('job_seeker', 'read')
  jobSeekerCheck(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.service.check({ id: req.user.sub, role: req.user.role }, 'job_seeker', id);
  }

  @Get('businesses/:id/erase-check')
  @RequireRoles('ceo', 'manager', 'team_lead', 'call_agent', 'field_agent')
  @RequirePermission('business', 'read')
  businessCheck(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.service.check({ id: req.user.sub, role: req.user.role }, 'business', id);
  }

  /** "Ask to delete": a call agent, field agent or Team Lead; the CEO decides. */
  @Post('job-seekers/:id/delete-request')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('call_agent', 'field_agent', 'team_lead')
  // Asking changes nothing on the record, so anyone who may SEE it may ask (a Team Lead: his own team's records).
  @RequirePermission('job_seeker', 'read')
  jobSeekerAsk(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: { reason?: unknown; note?: unknown }) {
    return this.service.ask({ id: req.user.sub, role: req.user.role }, 'job_seeker', id, body ?? {});
  }

  @Post('businesses/:id/delete-request')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('call_agent', 'field_agent', 'team_lead')
  // Asking changes nothing on the record: a call agent may ask about any business he can see, not only his own leads.
  @RequirePermission('business', 'read')
  businessAsk(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: { reason?: unknown; note?: unknown }) {
    return this.service.ask({ id: req.user.sub, role: req.user.role }, 'business', id, body ?? {});
  }

  @Get('profile-deletions')
  @RequireRoles('ceo')
  list(@Req() req: AuthedRequest, @Query('status') status?: string) {
    return this.service.list({ id: req.user.sub, role: req.user.role }, status);
  }

  @Post('profile-deletions/:id/approve')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('ceo')
  approve(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.service.approve({ id: req.user.sub, role: req.user.role }, id);
  }

  @Post('profile-deletions/:id/decline')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('ceo')
  decline(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: { note?: unknown }) {
    return this.service.decline({ id: req.user.sub, role: req.user.role }, id, body ?? {});
  }
}

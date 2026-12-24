import { Controller, Get, Param, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PersonTimelineService } from './person-timeline.service';

type Authed = Request & { user: JwtPayload };

/** The person page and the business page (owner, 23 Dec 2026). Read only. Field agents, HR, Finance and the Quality Auditor never open them. */
@Controller('person-timeline')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class PersonTimelineController {
  constructor(private readonly timeline: PersonTimelineService) {}

  private actor(req: Authed) {
    return { id: req.user.sub, role: req.user.role };
  }

  /** A number nobody registered (a caller, a chat). */
  @Get('phone')
  @RequireRoles('ceo', 'manager', 'team_lead', 'call_agent')
  phone(@Req() req: Authed, @Query('phone') phone?: string, @Query('filter') filter?: string, @Query('cursor') cursor?: string) {
    return this.timeline.phone(this.actor(req), phone, { filter, cursor });
  }

  @Get('job-seekers/:id')
  @RequireRoles('ceo', 'manager', 'team_lead', 'call_agent')
  jobSeeker(@Req() req: Authed, @Param('id') id: string, @Query('filter') filter?: string, @Query('cursor') cursor?: string) {
    return this.timeline.record(this.actor(req), 'job_seeker', id, { filter, cursor });
  }

  @Get('businesses/:id')
  @RequireRoles('ceo', 'manager', 'team_lead', 'call_agent')
  business(@Req() req: Authed, @Param('id') id: string, @Query('filter') filter?: string, @Query('cursor') cursor?: string) {
    return this.timeline.record(this.actor(req), 'business', id, { filter, cursor });
  }
}

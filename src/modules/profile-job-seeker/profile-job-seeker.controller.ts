import { Body, Controller, Get, Param, Patch, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { JobSeekerDetailsService } from './job-seeker-details.service';
import { ProfileJobSeekerService } from './profile-job-seeker.service';

type Authed = Request & { user: JwtPayload };

/**
 * The one-page job seeker profile (owner, 28 Dec 2026). Who may open whom is applied by the service (anything outside the
 * viewer's scope is 404). Field agents, HR, Finance and the Quality Auditor never open it.
 */
@Controller('profiles/job-seekers')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class ProfileJobSeekerController {
  constructor(
    private readonly profiles: ProfileJobSeekerService,
    private readonly details: JobSeekerDetailsService,
  ) {}

  @Get(':id')
  @RequireRoles('ceo', 'manager', 'team_lead', 'call_agent')
  profile(@Param('id') id: string, @Req() req: Authed) {
    return this.profiles.profile(req.user, id);
  }

  /** Saved at once, no approval (owner). Every change is audited and shows on the timeline. */
  @Patch(':id/details')
  @RequireRoles('ceo', 'manager', 'team_lead', 'call_agent')
  async update(@Param('id') id: string, @Body() body: unknown, @Req() req: Authed) {
    const seeker = await this.profiles.open(req.user, id);
    await this.details.save(req.user, seeker, body);
    return this.profiles.profile(req.user, seeker.id);
  }
}

import { Controller, Get, Param, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { ProfileBusinessService } from './profile-business.service';

type Authed = Request & { user: JwtPayload };

/** The one-page business profile (28 Dec 2026). Field agents, HR, Finance and the Quality Auditor never open it. */
@Controller('profiles')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class ProfileBusinessController {
  constructor(private readonly profiles: ProfileBusinessService) {}

  @Get('businesses/:id')
  @RequireRoles('ceo', 'manager', 'team_lead', 'call_agent')
  business(@Req() req: Authed, @Param('id') id: string) {
    return this.profiles.profile({ id: req.user.sub, role: req.user.role }, id);
  }
}

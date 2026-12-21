import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { RegisterForAgentService } from './register-for-agent.service';

/** The "Who will handle this?" picker: the active call and field agents the CEO, a Manager or a Team Lead may pick. */
@Controller('register-for-agent')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo', 'manager', 'team_lead')
export class RegisterForAgentController {
  constructor(private readonly service: RegisterForAgentService) {}

  @Get('agents')
  @RequireRoles('ceo', 'manager', 'team_lead')
  agents(@Req() req: Request & { user: JwtPayload }) {
    return this.service.pickable({ sub: req.user.sub, role: req.user.role });
  }
}

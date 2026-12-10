import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PricingService } from '../pricing/pricing.service';
import { buildPlaybook } from './playbook';

/** The call playbook: scripts, answers and a practice quiz, with prices from Settings. Nothing about any customer. */
@Controller('playbook')
@UseGuards(JwtAuthGuard, RbacGuard)
export class PlaybookController {
  constructor(private readonly pricing: PricingService) {}

  @Get()
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo', 'quality_auditor')
  async get() {
    return buildPlaybook(await this.pricing.current());
  }
}

import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { seesMoney } from '../../common/rbac/money-visibility';
import { PricingService } from '../pricing/pricing.service';
import { buildPlaybook } from './playbook';

type AuthedRequest = Request & { user: JwtPayload };

/** The call playbook: scripts, answers and a practice quiz, with prices from Settings. Nothing about any customer. */
@Controller('playbook')
@UseGuards(JwtAuthGuard, RbacGuard)
export class PlaybookController {
  constructor(private readonly pricing: PricingService) {}

  @Get()
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo', 'quality_auditor')
  async get(@Req() req: AuthedRequest) {
    // A Manager (and any other money-blind role, e.g. the Quality Auditor) never sees money
    // (AGENTS.md §7): built without a rupee figure, so the money-visibility interceptor never has
    // one to hide (QA, BUG-MGR-01 — a literal "₹ (hidden)" used to leak into these scripts).
    return buildPlaybook(await this.pricing.current(), seesMoney(req.user.role));
  }
}

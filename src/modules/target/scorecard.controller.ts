import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { queryText } from '../../common/http/plain-query';
import { ScorecardService } from './scorecard.service';

/**
 * Agent scorecards (owner, 19 Dec 2026; month 1 measure only). An agent gets his own card and his team's ranking on the
 * main figure; a Team Lead his team, a Manager his tree, the CEO everyone. Finance and the other roles are refused.
 */
@Controller('scorecards')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
export class ScorecardController {
  constructor(private readonly scorecards: ScorecardService) {}

  @Get()
  get(@Query('month') month: unknown, @Query('staffId') staffId: unknown, @Req() req: Request & { user: JwtPayload }) {
    return this.scorecards.forViewer(req.user, {
      month: queryText(month, 'month') ?? undefined,
      staffId: queryText(staffId, 'staffId') ?? undefined,
    });
  }
}

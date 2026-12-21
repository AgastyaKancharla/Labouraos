import { Body, Controller, Get, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { queryText } from '../../common/http/plain-query';
import { ScorecardService } from './scorecard.service';
import { ScorecardTargetService } from './scorecard-target.service';

/**
 * Agent scorecards (owner, 19 Dec 2026; month 1 measure only). An agent gets his own card and his team's ranking on the
 * main figure; a Team Lead his team, a Manager his tree, the CEO everyone. Finance and the other roles are refused.
 */
@Controller('scorecards')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
export class ScorecardController {
  constructor(private readonly scorecards: ScorecardService) {}

  /** `?week=YYYY-MM-DD` (any day of a Monday-Saturday week) or `?month=YYYY-MM`; `staffId` opens one agent's full card. */
  @Get()
  get(@Query('month') month: unknown, @Query('week') week: unknown, @Query('staffId') staffId: unknown, @Req() req: Request & { user: JwtPayload }) {
    return this.scorecards.forViewer(req.user, {
      month: queryText(month, 'month') ?? undefined,
      week: queryText(week, 'week') ?? undefined,
      staffId: queryText(staffId, 'staffId') ?? undefined,
    });
  }
}

/**
 * Scorecard targets (owner, 20-21 Dec 2026): stored as data, edited only by the CEO, every edit audited. Owner, 21 Dec
 * 2026 ("update them in whole software so the agents, CEO, manager, TL, everyone can see it"): a Team Lead and a
 * Manager may READ them (their old "set targets" screens point here for call agents); only the CEO writes.
 */
@Controller('scorecard-targets')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class ScorecardTargetController {
  constructor(private readonly targets: ScorecardTargetService) {}

  @Get()
  @RequireRoles('ceo', 'manager', 'team_lead')
  view() {
    return this.targets.view('call_agent');
  }

  @Put()
  update(@Body() body: Record<string, unknown>, @Req() req: Request & { user: JwtPayload }) {
    return this.targets.update(req.user, body ?? {});
  }
}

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
 * Scorecard targets (owner, 20-21 Dec 2026): stored as data, edited only by the CEO, every edit audited. Nobody else
 * reads or writes them here (agents and seniors see their effect on the scorecard itself).
 */
@Controller('scorecard-targets')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class ScorecardTargetController {
  constructor(private readonly targets: ScorecardTargetService) {}

  @Get()
  view() {
    return this.targets.view('call_agent');
  }

  @Put()
  update(@Body() body: Record<string, unknown>, @Req() req: Request & { user: JwtPayload }) {
    return this.targets.update(req.user, body ?? {});
  }
}

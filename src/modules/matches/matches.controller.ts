import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { queryText } from '../../common/http/plain-query';
import { MatchesQuery, MatchesService } from './matches.service';
import { MatchesBookingService } from './matches-booking.service';
import { MatchesNeedsActionService } from './matches-needs-action.service';

/**
 * The Matches tab (owner, 19 Dec 2026): every saved job seeker and every saved vacancy, who fits whom, readiness and the
 * next step. Read-only. Call agents, field agents, Team Leads, Managers and the CEO; the service scopes the records.
 */
@Controller('matches')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
export class MatchesController {
  constructor(
    private readonly matches: MatchesService,
    private readonly booking: MatchesBookingService,
    private readonly needsAction: MatchesNeedsActionService,
  ) {}

  /** "Paid, needs action" (owner, 21 Dec 2026): paid businesses and job seekers with missing details. */
  @Get('needs-action')
  needsActionList(@Req() req: Request & { user: JwtPayload }) {
    return this.needsAction.list(req.user);
  }

  /** The agents a Team Lead, Manager or the CEO can pick as "Agent who follows up" (empty for an agent). */
  @Get('follow-up-agents')
  followUpAgents(@Req() req: Request & { user: JwtPayload }) {
    return this.booking.followUpAgents(req.user);
  }

  /** What the Book interview box needs for one vacancy and one job seeker: slots, walk-in hours, warning. */
  @Get('book-options/:vacancyId/:jobSeekerId')
  bookOptions(@Param('vacancyId') vacancyId: string, @Param('jobSeekerId') jobSeekerId: string, @Req() req: Request & { user: JwtPayload }) {
    return this.booking.bookOptions(req.user, vacancyId, jobSeekerId);
  }

  /** The CEO Command Center's "Matching" card: counts only. */
  @Get('overview')
  @RequireRoles('ceo')
  overview(@Req() req: Request & { user: JwtPayload }) {
    return this.matches.overview(req.user);
  }

  /** Today's matches (owner, 20 Dec 2026): Ready jobs with the best people for each, paid and not paid. */
  @Get('today')
  today(@Query() query: Record<string, unknown>, @Req() req: Request & { user: JwtPayload }) {
    return this.matches.today(req.user, readQuery(query));
  }

  @Get('vacancies')
  vacancies(@Query() query: Record<string, unknown>, @Req() req: Request & { user: JwtPayload }) {
    return this.matches.vacancies(req.user, readQuery(query));
  }

  @Get('vacancies/:id/job-seekers')
  seekersForVacancy(@Param('id') id: string, @Query() query: Record<string, unknown>, @Req() req: Request & { user: JwtPayload }) {
    return this.matches.seekersForVacancy(req.user, id, readQuery(query));
  }

  @Get('job-seekers')
  seekers(@Query() query: Record<string, unknown>, @Req() req: Request & { user: JwtPayload }) {
    return this.matches.seekers(req.user, readQuery(query));
  }

  @Get('job-seekers/:id/vacancies')
  vacanciesForSeeker(@Param('id') id: string, @Query() query: Record<string, unknown>, @Req() req: Request & { user: JwtPayload }) {
    return this.matches.vacanciesForSeeker(req.user, id, readQuery(query));
  }
}

function readQuery(query: Record<string, unknown>): MatchesQuery {
  const pick = (name: keyof MatchesQuery) => queryText(query[name], name) ?? undefined;
  return {
    trade: pick('trade'),
    area: pick('area'),
    readiness: pick('readiness'),
    hasMatches: pick('hasMatches'),
    showPast: pick('showPast'),
    mine: pick('mine'),
    page: pick('page'),
    perJob: pick('perJob'),
  };
}

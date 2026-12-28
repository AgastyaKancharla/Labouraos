import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { ALL_STAFF_ROLES } from '../../common/rbac/rbac.types';
import { CALLER_NUMBER_ANSWER } from '../../common/rbac/pii-masking.interceptor';
import { CallWorkService } from './call-work.service';
import { MatchmakerService, MarkChasingBody } from './matchmaker.service';
import { CallPeopleService } from './call-people.service';
import { queryText } from '../../common/http/plain-query';
import { SearchService } from './search.service';
import { VacancyBoardService } from './vacancy-board.service';
import { AgentHomeService, MY_DAY_RANGES, type MyDayRange } from './agent-home.service';

type AuthedRequest = Request & { user: JwtPayload };

function listQuery(q: unknown, filter: unknown, offset: unknown, limit: unknown) {
  return {
    q: queryText(q, 'q')?.slice(0, 64),
    filter: queryText(filter, 'filter'),
    offset: queryText(offset, 'offset'),
    limit: queryText(limit, 'limit'),
  };
}

/**
 * The call agent console's daily-work reads (designs CA03 Home, CA04 profile,
 * CA05 on call, CA10 follow-ups, CA11 targets, CA17 incoming call). Call
 * agents only; every answer is about the signed-in agent's own work.
 */
@Controller('call-work')
@UseGuards(JwtAuthGuard, RbacGuard)
export class CallWorkController {
  constructor(
    private readonly work: CallWorkService,
    private readonly people: CallPeopleService,
    private readonly matchmaker: MatchmakerService,
    private readonly vacancyBoard: VacancyBoardService,
    private readonly agentHome: AgentHomeService,
  ) {}

  /**
   * 18 Dec 2026 (owner: "agents need to see the available vacancies so they can finalise in one call"): the Vacancies tab.
   * Open vacancies with an opening left, newest first; ?trade= ?area= ?q= ?ready=1 ?offset= ?limit=. No phone, no fee.
   * A call agent (any lane) and the CEO see every vacancy; a Team Lead his team's, a Manager his tree's (role table).
   */
  @Get('vacancies')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  vacancies(
    @Req() req: AuthedRequest,
    @Query('trade') trade?: unknown,
    @Query('area') area?: unknown,
    @Query('q') q?: unknown,
    @Query('ready') ready?: unknown,
    @Query('offset') offset?: unknown,
    @Query('limit') limit?: unknown,
  ) {
    return this.vacancyBoard.list(req.user, {
      trade: queryText(trade, 'trade'),
      area: queryText(area, 'area'),
      q: queryText(q, 'q'),
      ready: queryText(ready, 'ready'),
      offset: queryText(offset, 'offset'),
      limit: queryText(limit, 'limit'),
    });
  }

  /**
   * The console lists (rev 210, 23 Nov): My job seekers, My businesses, My referral partners —
   * the agent's own people only, with the row's status line and one button, needs action first.
   * ?q= search, ?filter= all|needs_action|waiting_tl|active|done, ?offset=&limit= for "Load more".
   */
  @Get('my/job-seekers')
  @RequireRoles('call_agent')
  myJobSeekers(@Req() req: AuthedRequest, @Query('q') q?: unknown, @Query('filter') filter?: unknown, @Query('offset') offset?: unknown, @Query('limit') limit?: unknown, @Query('sort') sort?: unknown, @Query('areas') areas?: unknown) {
    return this.people.jobSeekers(req.user, { ...listQuery(q, filter, offset, limit), sort: queryText(sort, 'sort'), areas: queryText(areas, 'areas') });
  }

  /** Owner, 21 Dec 2026: the Area filter's choices on My job seekers (home or preferred work areas of his own people, with counts). */
  @Get('my/job-seekers/areas')
  @RequireRoles('call_agent')
  myJobSeekerAreas(@Req() req: AuthedRequest) {
    return this.people.jobSeekerAreas(req.user);
  }

  @Get('my/businesses')
  @RequireRoles('call_agent')
  myBusinesses(@Req() req: AuthedRequest, @Query('q') q?: unknown, @Query('filter') filter?: unknown, @Query('offset') offset?: unknown, @Query('limit') limit?: unknown, @Query('areas') areas?: unknown) {
    return this.people.businesses(req.user, { ...listQuery(q, filter, offset, limit), areas: queryText(areas, 'areas') });
  }

  /** Owner, 21 Dec 2026: the Area filter's choices on My businesses (the shop areas of his own businesses, with counts). */
  @Get('my/businesses/areas')
  @RequireRoles('call_agent')
  myBusinessAreas(@Req() req: AuthedRequest) {
    return this.people.businessAreas(req.user);
  }

  @Get('my/referrals')
  @RequireRoles('call_agent')
  myReferrals(@Req() req: AuthedRequest, @Query('q') q?: unknown, @Query('filter') filter?: unknown, @Query('offset') offset?: unknown, @Query('limit') limit?: unknown) {
    return this.people.referrals(req.user, listQuery(q, filter, offset, limit));
  }

  /**
   * 12 Dec 2026 (matchmaker console): interviews today, interviews waiting for the owner's result, and selections whose
   * fee is not paid. Phones as the last 4 digits, no rupees. A supply-lane agent gets 403.
   */
  @Get('matchmaker')
  @RequireRoles('call_agent')
  matchmakerLists(@Req() req: AuthedRequest) {
    return this.matchmaker.lists(req.user);
  }

  /** "Mark chasing": a note and the next call time on a chase task (his own, or one nobody holds yet). */
  @Post('matchmaker/chases/:taskId/mark')
  @RequireRoles('call_agent')
  markChasing(@Req() req: AuthedRequest, @Param('taskId') taskId: string, @Body() body: MarkChasingBody) {
    return this.matchmaker.markChasing(req.user, taskId, body ?? {});
  }

  @Get('home')
  @RequireRoles('call_agent')
  home(@Req() req: AuthedRequest) {
    return this.work.home(req.user);
  }

  /** Home (owner-locked design, 28 Dec 2026): today's own registrations, app sign-ups that need him, chat unread counts. */
  @Get('home-extra')
  @RequireRoles('call_agent')
  homeExtra(@Req() req: AuthedRequest) {
    return this.agentHome.extra(req.user.sub);
  }

  /** Home "My day": his own numbers for ?range=today|yesterday|week. Counts only, no rupees. */
  @Get('my-day')
  @RequireRoles('call_agent')
  myDay(@Req() req: AuthedRequest, @Query('range') range?: unknown) {
    const wanted = queryText(range, 'range');
    return this.agentHome.myDay(req.user.sub, MY_DAY_RANGES.includes(wanted as MyDayRange) ? (wanted as MyDayRange) : 'today');
  }

  @Get('queue')
  @RequireRoles('call_agent')
  async queue(@Req() req: AuthedRequest) {
    const { items, ctx } = await this.work.queue(req.user.sub);
    return { now: ctx.now.toISOString(), items };
  }

  /** "Call next": picks the most urgent person and dials through the calling system. */
  @Post('call-next')
  @RequireRoles('call_agent')
  callNext(@Req() req: AuthedRequest, @Body() body: { skip?: unknown }) {
    const skip = Array.isArray(body?.skip) ? body.skip.filter((v): v is string => typeof v === 'string').slice(0, 200) : [];
    return this.work.callNext(req.user, skip);
  }

  @Get('people/:ref')
  @RequireRoles('call_agent')
  profile(@Req() req: AuthedRequest, @Param('ref') ref: string) {
    return this.work.profile(req.user, ref);
  }

  /** Owner, 18 Dec 2026: the CEO's step-by-step registration status, for a job seeker or business the agent may open. */
  @Get('people/:ref/registration-status')
  @RequireRoles('call_agent')
  registrationStatus(@Req() req: AuthedRequest, @Param('ref') ref: string) {
    return this.work.registrationStatus(req.user, ref);
  }

  @Get('people/:ref/jobs')
  @RequireRoles('call_agent')
  jobs(@Req() req: AuthedRequest, @Param('ref') ref: string, @Query('page') page?: string, @Query('vacancy') vacancy?: string) {
    return this.work.jobs(ref, page ? Number.parseInt(page, 10) || 1 : 1, vacancy || undefined, req.user);
  }

  @Get('calls/:id')
  @RequireRoles('call_agent')
  call(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.work.call(req.user, id);
  }

  @Get('follow-ups')
  @RequireRoles('call_agent')
  followUps(@Req() req: AuthedRequest) {
    return this.work.followUps(req.user);
  }

  @Get('follow-ups/:id')
  @RequireRoles('call_agent')
  followUp(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.work.followUp(req.user, id);
  }

  @Get('incoming/:callbackTaskId')
  @RequireRoles('call_agent')
  incoming(@Req() req: AuthedRequest, @Param('callbackTaskId') id: string) {
    // The caller's full number is shown on this card only (owner, 17 Dec 2026), audited in the service.
    (req as unknown as Record<string, unknown>)[CALLER_NUMBER_ANSWER] = true;
    return this.work.incoming(req.user, id);
  }

  @Get('targets')
  @RequireRoles('call_agent')
  targets(@Req() req: AuthedRequest) {
    return this.work.targets(req.user);
  }
}

/**
 * GET /search?q=…&type=… — the search bar on every staff screen. Scoped to
 * what the role may see; phone numbers always as the last 4 digits.
 */
@Controller('search')
@UseGuards(JwtAuthGuard, RbacGuard)
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  @RequireRoles(...ALL_STAFF_ROLES)
  search(@Req() req: AuthedRequest, @Query('q') q?: string, @Query('type') type?: string) {
    return this.searchService.search(req.user, q ?? '', type || undefined);
  }
}

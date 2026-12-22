import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { CeoQualityPicksService } from './ceo-quality-picks.service';
import { TeamLeadQualityService } from './team-lead-quality.service';

type Authed = Request & { user: JwtPayload };

/**
 * MG-Quality (9 Dec 2026): the Manager's call audits. Same console as the Team Lead's, but over his whole reporting
 * tree: every agent and Team Lead under him, any call in it (spot checks). Another Manager's people are 404, his own
 * calls 403 (only the CEO audits a Manager's calls). Managers only; phone numbers are last 4 digits and no money.
 */
@Controller('manager/quality')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('manager')
@UseInterceptors(PiiMaskingInterceptor)
export class ManagerQualityController {
  constructor(private readonly quality: TeamLeadQualityService) {}

  private actor(req: Authed) {
    return { id: req.user.sub, role: req.user.role };
  }

  @Get()
  @RequireRoles('manager')
  board(@Req() req: Authed, @Query() query: { from?: string; to?: string }) {
    return this.quality.board(this.actor(req), query);
  }

  /** Averages by kind of audit (Team Lead, Quality Auditor, Manager) for his tree. Read-only. */
  @Get('by-type')
  @RequireRoles('manager')
  byType(@Req() req: Authed, @Query() query: { from?: string; to?: string; staffId?: string }) {
    return this.quality.byType(this.actor(req), query);
  }

  @Get('agents/:staffId/calls')
  @RequireRoles('manager')
  agentCalls(@Req() req: Authed, @Param('staffId') staffId: string, @Query() query: Record<string, unknown>) {
    return this.quality.agentCalls(this.actor(req), staffId, query);
  }

  @Get('calls/:callId')
  @RequireRoles('manager')
  call(@Req() req: Authed, @Param('callId') callId: string) {
    return this.quality.callDetail(this.actor(req), callId);
  }

  @Post('calls/:callId/audit')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('manager')
  audit(@Req() req: Authed, @Param('callId') callId: string, @Body() body: Record<string, unknown>) {
    return this.quality.saveAudit(this.actor(req), callId, body ?? {});
  }
}

/** The CEO's version of "By audit type": every agent and Team Lead. Read-only, no bell, no export. */
@Controller('ceo/quality')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
@UseInterceptors(PiiMaskingInterceptor)
export class CeoQualityByTypeController {
  constructor(
    private readonly quality: TeamLeadQualityService,
    private readonly picks: CeoQualityPicksService,
  ) {}

  /** 22 Dec 2026 (owner): this week's 5 picks for every agent, with how many are scored. `?week=` is any day (IST) of the week. */
  @Get('picks')
  @RequireRoles('ceo')
  allPicks(@Req() req: Authed, @Query() query: { week?: string }) {
    return this.picks.picks({ id: req.user.sub, role: req.user.role }, { week: query.week });
  }

  @Get('picks/:staffId')
  @RequireRoles('ceo')
  agentPicks(@Req() req: Authed, @Param('staffId') staffId: string, @Query() query: { week?: string }) {
    return this.picks.picks({ id: req.user.sub, role: req.user.role }, { week: query.week, staffId });
  }

  @Get('by-type')
  @RequireRoles('ceo')
  byType(@Req() req: Authed, @Query() query: { from?: string; to?: string; staffId?: string }) {
    return this.quality.byType({ id: req.user.sub, role: req.user.role }, query);
  }

  /** 19 Dec 2026 (owner): the CEO scores a recording from his Call center ("Recordings to review"). Any call by a
   * call agent, field agent, Team Lead or Manager; never his own. Same form and rules as everyone's audits. */
  @Get('calls/:callId')
  @RequireRoles('ceo')
  call(@Req() req: Authed, @Param('callId') callId: string) {
    return this.quality.callDetail({ id: req.user.sub, role: req.user.role }, callId);
  }

  @Post('calls/:callId/audit')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('ceo')
  audit(@Req() req: Authed, @Param('callId') callId: string, @Body() body: Record<string, unknown>) {
    return this.quality.saveAudit({ id: req.user.sub, role: req.user.role }, callId, body ?? {});
  }
}

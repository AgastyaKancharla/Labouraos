import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { TeamLeadQualityService } from './team-lead-quality.service';

type Authed = Request & { user: JwtPayload };

/**
 * The Quality Auditor's console (`/quality`, 9 Dec 2026). One auditor per Manager: he sees the call agents, field agents
 * and Team Leads under that one Manager (never the Manager, never another Manager's people, never himself), picks calls
 * himself from a list (nothing is picked for him), listens read-only, and scores with the same weighted form (v2) as the
 * Team Lead and the Manager. He edits only his own audits. Out of scope is 404, a critical fail goes to his Manager,
 * every audit and every play is audit-logged. Quality Auditors only: phone numbers are the last 4 digits and no money
 * (default-deny masking), and he has no other route in the software except his own bell, photo and sign-in.
 */
@Controller('quality')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('quality_auditor')
@UseInterceptors(PiiMaskingInterceptor)
export class QualityAuditorController {
  constructor(private readonly quality: TeamLeadQualityService) {}

  private actor(req: Authed) {
    return { id: req.user.sub, role: req.user.role };
  }

  /** People in scope with their call counts, his weekly target (3 per person) and what is done. */
  @Get('board')
  @RequireRoles('quality_auditor')
  board(@Req() req: Authed, @Query() query: { from?: string; to?: string }) {
    return this.quality.board(this.actor(req), query);
  }

  /** The audit queue: recorded calls in his scope that he has not audited yet. */
  @Get('queue')
  @RequireRoles('quality_auditor')
  queue(@Req() req: Authed, @Query() query: Record<string, unknown>) {
    return this.quality.queue(this.actor(req), query);
  }

  @Get('agents/:staffId/calls')
  @RequireRoles('quality_auditor')
  agentCalls(@Req() req: Authed, @Param('staffId') staffId: string, @Query() query: Record<string, unknown>) {
    return this.quality.agentCalls(this.actor(req), staffId, query);
  }

  @Get('calls/:callId')
  @RequireRoles('quality_auditor')
  call(@Req() req: Authed, @Param('callId') callId: string) {
    return this.quality.callDetail(this.actor(req), callId);
  }

  @Post('calls/:callId/audit')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('quality_auditor')
  audit(@Req() req: Authed, @Param('callId') callId: string, @Body() body: Record<string, unknown>) {
    return this.quality.saveAudit(this.actor(req), callId, body ?? {});
  }

  /** My audits of one month. */
  @Get('history')
  @RequireRoles('quality_auditor')
  history(@Req() req: Authed, @Query() query: { month?: string; page?: string }) {
    return this.quality.myAudits(this.actor(req), query);
  }
}

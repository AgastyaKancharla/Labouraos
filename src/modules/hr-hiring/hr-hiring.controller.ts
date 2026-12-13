import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrHiringService } from './hr-hiring.service';

type AuthedRequest = Request & { user: JwtPayload };

/**
 * The hiring pipeline (HR wave 4). HR and the CEO only; every route is audited by `HrAuditInterceptor`.
 * Approving an opening (and so setting the pay range) is the CEO's alone.
 */
@Controller('hr/hiring')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('hr', 'ceo')
@UseInterceptors(PiiMaskingInterceptor, HrAuditInterceptor)
export class HrHiringController {
  constructor(private readonly hiring: HrHiringService) {}

  private actor(req: AuthedRequest) {
    return { id: req.user.sub, role: req.user.role };
  }

  @Get('openings')
  @RequireRoles('hr', 'ceo')
  openings(@Req() req: AuthedRequest, @Query('status') status?: string) {
    return this.hiring.listOpenings(this.actor(req), status);
  }

  @Post('openings')
  @RequireRoles('hr', 'ceo')
  createOpening(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.hiring.createOpening(body, this.actor(req));
  }

  @Post('openings/:id/approve')
  @RequireRoles('ceo')
  approve(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.hiring.approveOpening(id, body, this.actor(req));
  }

  @Post('openings/:id/close')
  @RequireRoles('hr', 'ceo')
  close(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.hiring.closeOpening(id, body, this.actor(req));
  }

  @Get('candidates')
  @RequireRoles('hr', 'ceo')
  candidates(@Query('stage') stage?: string, @Query('openingId') openingId?: string, @Query('q') q?: string) {
    return this.hiring.listCandidates({ stage, openingId, q });
  }

  @Post('candidates')
  @RequireRoles('hr', 'ceo')
  createCandidate(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.hiring.createCandidate(body, this.actor(req), new Date());
  }

  @Post('candidates/phone-check')
  @RequireRoles('hr', 'ceo')
  phoneCheck(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.hiring.phoneCheck(body, this.actor(req));
  }

  /** Who the interviewer picker offers (HR and the CEO only; the CEO is on it for the "Manager or CEO" round). */
  @Get('interviewers')
  @RequireRoles('hr', 'ceo')
  interviewers() {
    return this.hiring.interviewers();
  }

  @Get('kits')
  @RequireRoles('hr', 'ceo')
  kits() {
    return this.hiring.kits();
  }

  @Get('candidates/:id')
  @RequireRoles('hr', 'ceo')
  candidate(@Param('id', ParseUUIDPipe) id: string) {
    return this.hiring.candidate(id);
  }

  @Put('candidates/:id/stage')
  @RequireRoles('hr', 'ceo')
  stage(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.hiring.moveStage(id, body, this.actor(req), new Date());
  }

  @Put('candidates/:id/consent')
  @RequireRoles('hr', 'ceo')
  consent(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.hiring.recordConsent(id, body, this.actor(req), new Date());
  }

  @Put('candidates/:id/track')
  @RequireRoles('hr', 'ceo')
  track(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.hiring.setTrack(id, body, this.actor(req));
  }

  @Post('candidates/:id/rounds')
  @RequireRoles('hr', 'ceo')
  schedule(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.hiring.scheduleRound(id, body, this.actor(req), new Date());
  }

  @Put('rounds/:id/result')
  @RequireRoles('hr', 'ceo')
  result(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.hiring.recordResult(id, body, this.actor(req), new Date());
  }
}

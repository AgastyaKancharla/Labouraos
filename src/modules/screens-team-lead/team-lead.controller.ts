import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { TeamLeadChecksService } from './team-lead-checks.service';
import { TeamLeadQualityService } from './team-lead-quality.service';
import { TeamLeadScreensService } from './team-lead-screens.service';
import { StaffPhotoService } from '../staff/staff-photo.service';
import { TeamLeadTargetsService } from './team-lead-targets.service';
import { TeamLeadTodayService } from './team-lead-today.service';
import { TeamLeadDayReportService } from './team-lead-day-report.service';

type Authed = Request & { user: JwtPayload };

/** The Team Lead portal's own read endpoints and checks (designs T-*). Team Leads only, own team only. */
@Controller('team-lead')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('team_lead')
export class TeamLeadController {
  constructor(
    private readonly screens: TeamLeadScreensService,
    private readonly checks: TeamLeadChecksService,
    private readonly photos: StaffPhotoService,
    private readonly teamTargets: TeamLeadTargetsService,
    private readonly qualityAudits: TeamLeadQualityService,
    private readonly todayBoard: TeamLeadTodayService,
    private readonly dayReport: TeamLeadDayReportService,
  ) {}

  private actor(req: Authed) {
    return { id: req.user.sub, role: req.user.role };
  }

  @Get('team')
  @RequireRoles('team_lead')
  team(@Req() req: Authed) {
    return this.screens.team(this.actor(req));
  }

  @Get('today')
  @RequireRoles('team_lead')
  today(@Req() req: Authed) {
    return this.screens.today(this.actor(req));
  }

  /**
   * The Today page in one answer (Team Lead redesign, owner 21 Dec 2026): act now, the floor, the week's scorecard
   * points. Own team only; counts and points only. `?fresh=1` skips the short cache (after the Team Lead acted).
   */
  @Get('today-board')
  @RequireRoles('team_lead')
  todayBoardAnswer(@Req() req: Authed, @Query('fresh') fresh?: string) {
    return this.todayBoard.board(this.actor(req), { fresh: fresh === '1' });
  }

  /** Day report (21 Dec 2026): today per agent in scorecard words, what is still open, tomorrow, and today's note. */
  @Get('day-report')
  @RequireRoles('team_lead')
  dayReportView(@Req() req: Authed) {
    return this.dayReport.get(this.actor(req));
  }

  /** Save today's note to the Manager, `{ wentWell, stuck, needFromManager, send? }`; once sent it is fixed. */
  @Post('day-report')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('team_lead')
  saveDayReport(@Req() req: Authed, @Body() body: Record<string, unknown>) {
    return this.dayReport.save(this.actor(req), body && typeof body === 'object' ? body : {});
  }

  @Get('targets')
  @RequireRoles('team_lead')
  targets(@Req() req: Authed) {
    return this.screens.targets(this.actor(req));
  }

  /** T-Targets with the automatic split: the team's eight numbers and each agent's targets (Automatic / Set by hand). */
  @Get('targets/plan')
  @RequireRoles('team_lead')
  targetsPlan(@Req() req: Authed, @Query('year') year?: string, @Query('month') month?: string) {
    return this.teamTargets.plan(this.actor(req), year, month);
  }

  /** The Team Lead sets their own agents' targets by hand: { year, month, rows: [{ staffId, candidatesActivated?, … }] }. */
  @Put('targets')
  @RequireRoles('team_lead')
  saveTargets(@Req() req: Authed, @Body() body: { year?: unknown; month?: unknown; rows?: unknown }) {
    return this.teamTargets.save(this.actor(req), body ?? {});
  }

  @Post('targets/reset')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('team_lead')
  resetTarget(@Req() req: Authed, @Body() body: { year?: unknown; month?: unknown; staffId?: unknown; field?: unknown }) {
    return this.teamTargets.reset(this.actor(req), body ?? {});
  }

  @Post('targets/transfer')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('team_lead')
  transferTarget(@Req() req: Authed, @Body() body: { year?: unknown; month?: unknown; fromStaffId?: unknown; toStaffId?: unknown }) {
    return this.teamTargets.transfer(this.actor(req), body ?? {});
  }

  @Get('agents')
  @RequireRoles('team_lead')
  async agents(@Req() req: Authed) {
    const res = await this.screens.agents(this.actor(req));
    return { ...res, rows: await this.photos.withStaffPhotos(res.rows) };
  }

  @Get('agents/:id')
  @RequireRoles('team_lead')
  async agent(@Req() req: Authed, @Param('id') id: string) {
    // Team Lead redesign (21 Dec 2026): the agent page also says what he holds right now (`openWork`, counts only).
    const [detail, openWork] = await Promise.all([this.screens.agent(this.actor(req), id), this.todayBoard.openWork(this.actor(req), id)]);
    const [withPhoto] = await this.photos.withStaffPhotos([{ ...detail, openWork }]);
    return withPhoto;
  }

  @Post('agents/:id/notes')
  @RequireRoles('team_lead')
  addNote(@Req() req: Authed, @Param('id') id: string, @Body() body: { text?: string; kind?: string; callQualityScoreId?: string }) {
    return this.checks.addNote(this.actor(req), id, body ?? {});
  }

  @Get('attendance')
  @RequireRoles('team_lead')
  attendance(@Req() req: Authed, @Query('date') date?: string) {
    return this.screens.attendance(this.actor(req), date);
  }

  @Get('leave')
  @RequireRoles('team_lead')
  leave(@Req() req: Authed) {
    return this.screens.leaveBoard(this.actor(req));
  }

  @Get('reports')
  @RequireRoles('team_lead')
  reports(@Req() req: Authed, @Query('from') from?: string, @Query('to') to?: string) {
    return this.screens.reportDays(this.actor(req), from, to);
  }

  @Get('access')
  @RequireRoles('team_lead')
  access(@Req() req: Authed) {
    return this.screens.access(this.actor(req));
  }

  @Get('work')
  @RequireRoles('team_lead')
  work(@Req() req: Authed) {
    return this.checks.work(this.actor(req));
  }

  @Post('remind')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('team_lead')
  remind(@Req() req: Authed, @Body() body: { staffId?: string; jobSeekerId?: string; text?: string }) {
    return this.checks.remind(this.actor(req), body ?? {});
  }

  @Post('businesses/:id/move')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('team_lead')
  moveBusiness(@Req() req: Authed, @Param('id') id: string, @Body() body: { toStaffId?: string }) {
    return this.checks.moveBusiness(this.actor(req), id, body ?? {});
  }

  @Get('registrations')
  @RequireRoles('team_lead')
  registrations(@Req() req: Authed) {
    return this.checks.registrations(this.actor(req));
  }

  @Get('registrations/:id/selfie')
  @RequireRoles('team_lead')
  selfie(@Req() req: Authed, @Param('id') id: string, @Query('subjectType') subjectType?: string) {
    return this.checks.selfie(this.actor(req), id, subjectType);
  }

  @Post('registrations/:id/check')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('team_lead')
  checkRegistration(@Req() req: Authed, @Param('id') id: string, @Body() body: { verdict?: string; note?: string; subjectType?: string }) {
    return this.checks.checkRegistration(this.actor(req), id, body ?? {});
  }

  @Get('visits')
  @RequireRoles('team_lead')
  visits(@Req() req: Authed, @Query('date') date?: string) {
    return this.checks.visits(this.actor(req), date);
  }

  /** The visit's name-board photo and selfie as short-lived private links (never public). */
  @Get('visits/:id/photos')
  @RequireRoles('team_lead')
  visitPhotos(@Req() req: Authed, @Param('id') id: string) {
    return this.checks.visitPhotos(this.actor(req), id);
  }

  @Post('visits/:id/check')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('team_lead')
  checkVisit(@Req() req: Authed, @Param('id') id: string, @Body() body: { verdict?: string; note?: string }) {
    return this.checks.checkVisit(this.actor(req), id, body ?? {});
  }

  /** The Team Lead's board also carries `coaching` (21 Dec 2026): audits not coached yet and each agent's last coaching. */
  @Get('quality')
  @RequireRoles('team_lead')
  async quality(@Req() req: Authed, @Query() query: { from?: string; to?: string }) {
    const [board, coaching] = await Promise.all([this.qualityAudits.board(this.actor(req), query), this.todayBoard.coaching(this.actor(req))]);
    return { ...board, coaching };
  }

  @Get('quality/agents/:staffId/calls')
  @RequireRoles('team_lead')
  qualityAgentCalls(@Req() req: Authed, @Param('staffId') staffId: string, @Query() query: Record<string, unknown>) {
    return this.qualityAudits.agentCalls(this.actor(req), staffId, query);
  }

  @Get('quality/calls/:callId')
  @RequireRoles('team_lead')
  qualityCall(@Req() req: Authed, @Param('callId') callId: string) {
    return this.qualityAudits.callDetail(this.actor(req), callId);
  }

  @Post('quality/calls/:callId/audit')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('team_lead')
  auditCall(@Req() req: Authed, @Param('callId') callId: string, @Body() body: Record<string, unknown>) {
    return this.qualityAudits.saveAudit(this.actor(req), callId, body ?? {});
  }

  /** The six-tick score is closed (410): the audit form replaced it. */
  @Post('quality/:callId/score')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('team_lead')
  score() {
    return this.qualityAudits.oldScoreClosed();
  }
}

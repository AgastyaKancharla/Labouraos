import { AuditService } from '../../common/audit/audit.service';
import { StaffPhotoService } from '../staff/staff-photo.service';
import { Body, Controller, Get, NotFoundException, Optional, Param, Post, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { CeoCommandCenterService } from './ceo-command-center.service';
import { CeoJobSeekersService } from './ceo-job-seekers.service';
import { CeoBusinessesService } from './ceo-businesses.service';
import { CeoPlacementsService } from './ceo-placements.service';
import { CeoMoneyService } from './ceo-money.service';
import { CeoTeamService, parseMonth } from './ceo-team.service';
import { CeoOpsService } from './ceo-ops.service';
import { CeoAdminService } from './ceo-admin.service';
import { CeoBreachService } from './ceo-breach.service';
import { parseAreas } from '../area/area-filter';
import { cleanOption, cleanSearch, parseOptionalRange, parsePage, parseRange } from './ceo-common';
import { RecordPhotosService } from './record-photos.service';
import { CeoRegistrationsReportService } from './ceo-registrations-report.service';
import { BusinessChecksService } from './business-checks.service';
import { ReachRuleService } from '../missed-call-rule/reach-rule.service';

type AuthedRequest = Request & { user: JwtPayload };
type Q = Record<string, string | undefined>;

/**
 * Read endpoints behind the CEO portal screens (Command Center, lists and
 * detail pages). CEO only: the CEO, founders and co-founders see every single
 * thing (guide, "CEO and founders vs. Manager"); Managers, Finance and agents
 * are refused here and use their own portals. Full phone numbers in these
 * answers are logged by the PII interceptor, as for every CEO answer.
 */
@Controller('ceo')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
@UseInterceptors(PiiMaskingInterceptor)
export class CeoPortalController {
  constructor(
    private readonly commandCenter: CeoCommandCenterService,
    private readonly seekers: CeoJobSeekersService,
    private readonly businesses: CeoBusinessesService,
    private readonly placements: CeoPlacementsService,
    private readonly money: CeoMoneyService,
    private readonly team: CeoTeamService,
    private readonly photos: StaffPhotoService,
    private readonly ops: CeoOpsService,
    private readonly admin: CeoAdminService,
    private readonly breaches: CeoBreachService,
    private readonly recordPhotos: RecordPhotosService,
    private readonly checkQueue: BusinessChecksService,
    private readonly auditLog: AuditService,
    private readonly registrationsReport: CeoRegistrationsReportService,
    @Optional() private readonly reach?: ReachRuleService,
  ) {}

  // Command Center and reports ------------------------------------------

  /** Sidebar badge counts: interviews today and missed calls waiting. */
  @Get('nav-counts')
  @RequireRoles('ceo')
  navCounts() {
    return this.ops.navCounts(new Date());
  }

  /**
   * Dry run of the missed-call rule (owner, 27 Dec 2026): what the rule would do to every person with an open missed call, as
   * counts of people per state. READ-ONLY and works with the switch reach_rule off; it writes nothing. CEO only, no numbers or names.
   */
  @Get('missed-calls/dry-run')
  @RequireRoles('ceo')
  missedCallsDryRun() {
    if (!this.reach) throw new NotFoundException('The missed-call rule is not available');
    return this.reach.dryRun(new Date());
  }

  @Get('command-center/money')
  @RequireRoles('ceo')
  ccMoney(@Req() req: AuthedRequest, @Query() q: Q) {
    const now = new Date();
    return this.commandCenter.moneyRow(req.user.sub, parseRange(q.fromDate, q.toDate, now), now);
  }

  @Get('command-center/pipeline')
  @RequireRoles('ceo')
  ccPipeline(@Query() q: Q) {
    const now = new Date();
    return this.commandCenter.pipeline(parseRange(q.fromDate, q.toDate, now), now);
  }

  @Get('command-center/verticals')
  @RequireRoles('ceo')
  ccVerticals(@Query() q: Q) {
    const now = new Date();
    return this.commandCenter.verticals(parseRange(q.fromDate, q.toDate, now), now);
  }

  @Get('command-center/insights')
  @RequireRoles('ceo')
  ccInsights(@Query() q: Q) {
    const now = new Date();
    return this.commandCenter.insights(parseRange(q.fromDate, q.toDate, now), now);
  }

  /** Registrations report (a tab on Reports): how many registered, how, how long it took. Counts and minutes only. */
  @Get('reports/registrations')
  @RequireRoles('ceo')
  registrations(@Query() q: Q) {
    const now = new Date();
    const range = parseRange(q.fromDate, q.toDate, now);
    return this.registrationsReport.report(range, q.by === 'week' ? 'week' : 'day');
  }

  @Get('reports')
  @RequireRoles('ceo')
  reports(@Query() q: Q) {
    const now = new Date();
    return this.commandCenter.reports(parseRange(q.fromDate, q.toDate, now), now);
  }

  // Job seekers ----------------------------------------------------------

  @Get('job-seekers')
  @RequireRoles('ceo')
  jobSeekers(@Query() q: Q) {
    return this.seekers.list({
      range: parseOptionalRange(q.fromDate, q.toDate),
      page: parsePage(q.page, q.pageSize),
      search: cleanSearch(q.search),
      status: cleanOption(q.status),
      trade: cleanOption(q.trade),
      kyc: cleanOption(q.kyc),
      sort: cleanOption(q.sort),
      areas: parseAreas(q.areas),
      phoneContains: true,
      // 23 Dec 2026: the "Banned" chip (only the CEO and the Manager have it).
      includeBanned: true,
      // ?dateField=paid: the period is the payment day, so unpaid people drop out (CEO browser test 5 Dec, NB-04).
      dateField: q.dateField === 'paid' ? 'paid' : undefined,
    });
  }

  /** Owner, 21 Dec 2026: the Area filter of the job seeker list: home and preferred work areas that exist, with counts. */
  @Get('job-seekers/areas')
  @RequireRoles('ceo')
  jobSeekerAreas() {
    return this.seekers.areaFacets();
  }

  @Get('near-refund')
  @RequireRoles('ceo')
  nearRefund() {
    return this.seekers.nearRefund();
  }

  @Post('near-refund/remind')
  @RequireRoles('ceo')
  remind(@Req() req: AuthedRequest, @Body() body: { kind?: string; id?: string }) {
    return this.seekers.remindAgent(req.user.sub, body);
  }

  @Get('job-seekers/:id')
  @RequireRoles('ceo')
  jobSeeker(@Param('id') id: string) {
    return this.seekers.detail(id);
  }

  /** C-JobSeeker "Export record": the profile as a file, audited. Manager and above only (4 Dec 2026). */
  @Get('job-seekers/:id/export')
  @RequireRoles('ceo')
  async jobSeekerExport(@Req() req: AuthedRequest, @Param('id') id: string) {
    const detail = await this.seekers.detail(id);
    await this.auditLog.log({ actorId: req.user.sub, action: 'job_seeker.record_exported', entityType: 'job_seeker', entityCode: detail.code, changedFields: [] });
    return detail;
  }

  /** C-JobSeeker: the live selfie through a short-lived private link (audited), or kept: false. */
  @Get('job-seekers/:id/selfie')
  @RequireRoles('ceo')
  jobSeekerSelfie(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.recordPhotos.seekerSelfie({ id: req.user.sub, role: req.user.role }, null, id);
  }

  // Businesses, vacancies, interviews, introductions ---------------------

  @Get('businesses')
  @RequireRoles('ceo')
  businessList(@Query() q: Q) {
    return this.businesses.listBusinesses({
      range: parseOptionalRange(q.fromDate, q.toDate),
      page: parsePage(q.page, q.pageSize),
      search: cleanSearch(q.search),
      status: cleanOption(q.status),
      agent: cleanOption(q.agent),
      area: cleanOption(q.area),
      areas: parseAreas(q.areas),
      type: cleanOption(q.type),
      phoneContains: true,
    });
  }

  /** Owner, 21 Dec 2026: the Area filter of the business list: the shops' own areas that exist, with counts. */
  @Get('businesses/areas')
  @RequireRoles('ceo')
  businessAreas() {
    return this.businesses.areaFacets();
  }

  @Get('businesses/waiting')
  @RequireRoles('ceo')
  businessesWaiting() {
    return this.businesses.waiting();
  }

  @Get('introductions')
  @RequireRoles('ceo')
  introductions(@Query() q: Q) {
    return this.businesses.introductions({
      range: parseOptionalRange(q.fromDate, q.toDate),
      page: parsePage(q.page, q.pageSize),
      search: cleanSearch(q.search),
      outcome: cleanOption(q.outcome),
    });
  }

  @Get('businesses/:id')
  @RequireRoles('ceo')
  business(@Param('id') id: string) {
    return this.businesses.businessDetail(id);
  }

  /** C-Partner: the partner's own photo through a short-lived private link (audited), or kept: false. */
  @Get('referrals/:id/photo')
  @RequireRoles('ceo')
  partnerPhoto(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.recordPhotos.partnerPhoto({ id: req.user.sub, role: req.user.role }, null, id);
  }

  /** 25 Nov (rev 211, B3/B4): every business and vacancy waiting for a Team Lead check, with the reasons. */
  @Get('business-checks')
  @RequireRoles('ceo')
  businessChecks(@Req() req: AuthedRequest) {
    return this.checkQueue.queue({ business: null, vacancy: null, viewerId: req.user.sub });
  }

  /** 25 Nov (rev 211, B1): the owner's live selfie and shop photo, through short-lived private links (audited). */
  @Get('businesses/:id/owner-photos')
  @RequireRoles('ceo')
  ownerPhotos(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.recordPhotos.ownerPhotos({ id: req.user.sub, role: req.user.role }, null, id);
  }

  /** C-Business: one visit's name-board photo and the agent's selfie, through short-lived private links (audited). */
  @Get('businesses/:id/visits/:visitId/photos')
  @RequireRoles('ceo')
  visitPhotos(@Req() req: AuthedRequest, @Param('id') id: string, @Param('visitId') visitId: string) {
    return this.recordPhotos.visitPhotos({ id: req.user.sub, role: req.user.role }, null, id, visitId);
  }

  @Get('vacancies')
  @RequireRoles('ceo')
  vacancies(@Query() q: Q) {
    return this.businesses.listVacancies({
      range: parseOptionalRange(q.fromDate, q.toDate),
      page: parsePage(q.page, q.pageSize),
      search: cleanSearch(q.search),
      status: typeof q.status === 'string' && q.status ? q.status : undefined,
      trade: cleanOption(q.trade),
      area: cleanOption(q.area),
      age: cleanOption(q.age),
    });
  }

  @Get('vacancies/:id')
  @RequireRoles('ceo')
  vacancy(@Param('id') id: string) {
    return this.businesses.vacancyDetail(id);
  }

  @Get('interviews')
  @RequireRoles('ceo')
  interviews(@Query() q: Q) {
    const now = new Date();
    return this.businesses.interviews(parseRange(q.fromDate, q.toDate, now), now);
  }

  // Placements and claims ------------------------------------------------

  @Get('placements')
  @RequireRoles('ceo')
  placementList(@Query() q: Q) {
    return this.placements.list({
      range: parseOptionalRange(q.fromDate, q.toDate),
      page: parsePage(q.page, q.pageSize),
      search: cleanSearch(q.search),
      stage: cleanOption(q.stage),
      trade: cleanOption(q.trade),
    });
  }

  @Get('claims')
  @RequireRoles('ceo')
  claims(@Query() q: Q) {
    return this.placements.claims(parseOptionalRange(q.fromDate, q.toDate), parsePage(q.page, q.pageSize));
  }

  @Get('placements/:id')
  @RequireRoles('ceo')
  placement(@Param('id') id: string) {
    return this.placements.detail(id);
  }

  // Referral partners ----------------------------------------------------

  @Get('referrals')
  @RequireRoles('ceo')
  referrals(@Query() q: Q) {
    return this.money.referrals(parseOptionalRange(q.fromDate, q.toDate), parsePage(q.page, q.pageSize), {
      search: cleanSearch(q.search),
      type: cleanOption(q.type),
      payout: cleanOption(q.payout),
      checks: cleanOption(q.checks),
      phoneContains: true,
    });
  }

  @Get('referrals/:id')
  @RequireRoles('ceo')
  partner(@Param('id') id: string) {
    return this.money.partner(id);
  }

  // Money ----------------------------------------------------------------

  @Get('payments/in')
  @RequireRoles('ceo')
  moneyIn(@Query() q: Q) {
    const now = new Date();
    return this.money.moneyIn(parseRange(q.fromDate, q.toDate, now), parsePage(q.page, q.pageSize), cleanSearch(q.search), cleanOption(q.type));
  }

  @Get('payments/out')
  @RequireRoles('ceo')
  moneyOut(@Query() q: Q) {
    const now = new Date();
    return this.money.moneyOut(parseRange(q.fromDate, q.toDate, now), parsePage(q.page, q.pageSize), cleanOption(q.type), cleanOption(q.status));
  }

  @Get('payments/gst')
  @RequireRoles('ceo')
  gst(@Query() q: Q) {
    const now = new Date();
    return this.money.gst(parseRange(q.fromDate, q.toDate, now), parsePage(q.page, q.pageSize), cleanSearch(q.search));
  }

  @Get('refunds')
  @RequireRoles('ceo')
  refunds() {
    return this.money.refundsWithCeo();
  }

  // Team & access (part 2) ------------------------------------------------

  @Get('team')
  @RequireRoles('ceo')
  async teamList() {
    const res = await this.team.team(new Date());
    // Staff photo on the staff list (guide, 14 Nov), with whether a new one was asked for.
    return { ...res, rows: await this.photos.withPhotos(res.rows, (r) => r.id) };
  }

  @Get('teams')
  @RequireRoles('ceo')
  teamsList() {
    return this.team.teams(new Date());
  }

  @Post('teams/:id')
  @RequireRoles('ceo')
  nameTeam(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: { name?: unknown }) {
    return this.team.setTeamName(req.user, id, body ?? {});
  }

  @Get('devices')
  @RequireRoles('ceo')
  devices() {
    return this.team.devices(new Date());
  }

  @Get('access')
  @RequireRoles('ceo')
  access(@Query() q: Q) {
    const range = parseOptionalRange(q.fromDate, q.toDate);
    return this.team.access(new Date(), range.from, range.to);
  }

  @Get('targets')
  @RequireRoles('ceo')
  targetsBoard(@Query() q: Q) {
    const now = new Date();
    return this.team.targetsBoard(parseMonth(q.year, q.month, now), now);
  }

  /** C-Leaderboard for Today / This week / Custom (the month view uses /ceo/targets). */
  @Get('leaderboard')
  @RequireRoles('ceo')
  leaderboard(@Query() q: Q) {
    const now = new Date();
    return this.team.leaderboardRange(parseRange(q.fromDate, q.toDate, now), now);
  }

  /** CEO, founder or co-founder on a CEO-level account (CEO only). */
  @Post('team/:id/title')
  @RequireRoles('ceo')
  setTitle(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: { title?: unknown; reason?: unknown }) {
    return this.team.setTitle(req.user.sub, id, body ?? {});
  }

  @Post('targets/copy')
  @RequireRoles('ceo')
  copyTargets(@Req() req: AuthedRequest, @Body() body: { fromYear?: unknown; fromMonth?: unknown; toYear?: unknown; toMonth?: unknown }) {
    return this.team.copyTargets(req.user, body ?? {}, new Date());
  }

  // Operations -----------------------------------------------------------

  @Get('attendance')
  @RequireRoles('ceo')
  attendance(@Query() q: Q) {
    const now = new Date();
    return this.ops.attendance(parseRange(q.fromDate, q.toDate, now), now);
  }

  @Get('call-center')
  @RequireRoles('ceo')
  callCenter(@Req() req: AuthedRequest, @Query() q: Q) {
    const now = new Date();
    return this.ops.callCenter(req.user.sub, parseRange(q.fromDate, q.toDate, now), now);
  }

  @Get('field-ops')
  @RequireRoles('ceo')
  fieldOps(@Req() req: AuthedRequest, @Query() q: Q) {
    const now = new Date();
    return this.ops.fieldOps(req.user.sub, parseRange(q.fromDate, q.toDate, now), now);
  }

  /** Field ops: one shop visit's name-board photo and selfie, registered shop or not (short-lived links, audited). */
  @Get('field-ops/visits/:visitId/photos')
  @RequireRoles('ceo')
  fieldVisitPhotos(@Req() req: AuthedRequest, @Param('visitId') visitId: string) {
    return this.recordPhotos.fieldVisitPhotos({ id: req.user.sub, role: req.user.role }, visitId);
  }

  @Get('check-ins')
  @RequireRoles('ceo')
  checkins(@Query() q: Q) {
    const now = new Date();
    return this.ops.checkins(parseRange(q.fromDate, q.toDate, now), now);
  }

  // Admin ----------------------------------------------------------------

  @Get('audit')
  @RequireRoles('ceo')
  audit(@Query() q: Q) {
    return this.admin.audit(parseOptionalRange(q.fromDate, q.toDate), parsePage(q.page, q.pageSize), {
      search: cleanSearch(q.search),
      who: cleanOption(q.who),
      type: cleanOption(q.type),
    });
  }

  @Get('flags')
  @RequireRoles('ceo')
  flags(@Query() q: Q) {
    return this.admin.flags(
      parsePage(q.page, q.pageSize),
      { search: cleanSearch(q.search), status: cleanOption(q.status), severity: cleanOption(q.severity), kind: cleanOption(q.kind) },
      new Date(),
    );
  }

  @Get('privacy')
  @RequireRoles('ceo')
  privacy() {
    return this.admin.privacy(new Date());
  }

  // The 72-hour data-breach register (C-Privacy) ---------------------------

  @Get('privacy/breaches')
  @RequireRoles('ceo')
  breachList() {
    return this.breaches.list(new Date());
  }

  @Post('privacy/breaches')
  @RequireRoles('ceo')
  breachCreate(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.breaches.create(req.user.sub, body ?? {}, new Date());
  }

  @Post('privacy/breaches/:id/steps')
  @RequireRoles('ceo')
  breachStep(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.breaches.addStep(req.user.sub, id, body ?? {}, new Date());
  }

  @Post('privacy/breaches/:id/told')
  @RequireRoles('ceo')
  breachTold(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.breaches.recordTold(req.user.sub, id, body ?? {}, new Date());
  }

  @Post('privacy/breaches/:id/close')
  @RequireRoles('ceo')
  breachClose(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.breaches.close(req.user.sub, id, body ?? {}, new Date());
  }

  /** C2-28: a drill / test, or logged by mistake — closed without notifying anyone (reason required). */
  @Post('privacy/breaches/:id/close-without-notice')
  @RequireRoles('ceo')
  breachCloseWithoutNotice(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.breaches.closeWithoutNotice(req.user.sub, id, body ?? {}, new Date());
  }

  @Get('privacy/consents')
  @RequireRoles('ceo')
  consentRecords(@Query() q: Q) {
    return this.admin.consentRecords(parseOptionalRange(q.fromDate, q.toDate), parsePage(q.page, q.pageSize), {
      subjectType: cleanOption(q.subjectType),
      purpose: cleanOption(q.purpose),
      status: cleanOption(q.status),
      search: cleanSearch(q.search),
    });
  }

  @Get('system')
  @RequireRoles('ceo')
  system() {
    return this.admin.system(new Date());
  }

  @Get('pricing/history')
  @RequireRoles('ceo')
  pricingHistory() {
    return this.admin.pricingHistory(new Date());
  }

  @Get('pricing/minimum-wage')
  @RequireRoles('ceo')
  minimumWage() {
    return this.admin.minimumWage();
  }

  @Get('pricing/trades')
  @RequireRoles('ceo')
  tradeCounts() {
    return this.admin.tradeCounts();
  }
}

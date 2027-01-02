import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { AuthThrottlerGuard } from '../../common/auth/auth-throttler.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { StaffService } from './staff.service';
import { CreateStaffDto } from './dto/create-staff.dto';
import { QueryStaffDto } from './dto/query-staff.dto';
import { BootstrapStaffDto } from './dto/bootstrap-staff.dto';
import { Public } from '../../common/rbac/public.decorator';

type AuthenticatedRequest = Request & { user: JwtPayload };

@Controller('staff')
@UseInterceptors(PiiMaskingInterceptor)
export class StaffController {
  constructor(private readonly staffService: StaffService) {}

  /** Adds a staff member; the answer carries their temporary password, shown once (never cached). */
  @Post()
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'write')
  @RequireRoles('ceo', 'manager')
  create(@Body() dto: CreateStaffDto, @Req() req: AuthenticatedRequest) {
    return this.staffService.createStaff(dto, req.user);
  }

  /**
   * Public by design: creates the very first staff account (CEO) on an empty
   * database.
   *
   * Rationale for hardening (Phase 6.6 Task 4):
   * The repository is public, so this endpoint and its behaviour are documented
   * to anyone. Between initial deployment and the real bootstrap call, whoever
   * reached it first became CEO. Furthermore, issuing the TOTP secret once at
   * creation meant losing that single response bricked the account with no
   * recovery path.
   *
   * Hardened controls:
   * 1. Requires STAFF_BOOTSTRAP_SECRET supplied either in the `x-bootstrap-secret`
   *    header or the request body (`secret` / `bootstrapSecret`), compared in
   *    constant-time against the environment variable.
   * 2. Like every new account (rev 174–175), the first CEO gets a temporary
   *    password shown once in this answer (never cached) and sets their own
   *    password, selfie and authenticator at the first login. No password or
   *    authenticator secret travels here.
   * 3. Table lock, conditional insert, staff.count() === 0, rate limiting, and
   *    audit logging with the sentinel 'bootstrap' actor remain intact.
   */
  @Post('bootstrap')
  @Header('Cache-Control', 'no-store')
  @Public('first CEO account on an empty database; needs STAFF_BOOTSTRAP_SECRET')
  @UseGuards(AuthThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  bootstrap(
    @Body() dto: BootstrapStaffDto,
    @Headers('x-bootstrap-secret') headerSecret?: string,
  ) {
    const suppliedSecret = headerSecret || dto?.secret || dto?.bootstrapSecret;
    return this.staffService.bootstrapStaff(dto, suppliedSecret);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'read')
  @RequireRoles('ceo', 'manager', 'team_lead')
  list(@Query() query: QueryStaffDto, @Req() req: AuthenticatedRequest) {
    return this.staffService.listStaff(query, req.user);
  }

  @Get('without-reporting-line')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'read')
  @RequireRoles('ceo')
  withoutReportingLine() {
    return this.staffService.listWithoutReportingLine();
  }

  @Get('reporting-tree')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'read')
  @RequireRoles('ceo', 'manager')
  reportingTree(@Req() req: AuthenticatedRequest) {
    return this.staffService.reportingTree(req.user);
  }

  /** Password reset history: temporary passwords given and Forgot password requests. CEO: everyone. Manager: their own tree. */
  @Get('password-resets')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'read')
  @RequireRoles('ceo', 'manager')
  passwordResets(@Req() req: AuthenticatedRequest) {
    return this.staffService.listPasswordResets(req.user);
  }

  /** Work queues console (21 Dec 2026): CEO everyone, Manager his own tree. Declared before ':id'. */
  @Get('work-queues')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'read')
  @RequireRoles('ceo', 'manager')
  workQueues(@Req() req: AuthenticatedRequest) {
    return this.staffService.listWorkQueues(req.user);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'read')
  @RequireRoles('ceo', 'manager', 'team_lead')
  getById(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.staffService.getStaffById(id, req.user);
  }

  @Post(':id/reporting-line')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'write')
  @RequireRoles('ceo', 'manager')
  moveReportingLine(
    @Param('id') id: string,
    @Body()
    body: { reportsToId?: string; reason?: string; moveOpenWork?: boolean },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.staffService.moveReportingLine(id, body, req.user);
  }

  /** The CEO enters or corrects a joining date (payroll starts on it). */
  @Put(':id/joined-on')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'write')
  @RequireRoles('ceo')
  setJoinedOn(@Param('id') id: string, @Body('joinedOn') joinedOn: unknown, @Req() req: AuthenticatedRequest) {
    return this.staffService.setJoinedOn(id, joinedOn, req.user);
  }

  /**
   * The CEO marks or clears an owner account: their work counts in the lists,
   * but not in targets, leaderboard, attendance or salary (owner decision 14 Nov).
   */
  @Put(':id/owner-account')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'write')
  @RequireRoles('ceo')
  setOwnerAccount(@Param('id') id: string, @Body('ownerAccount') ownerAccount: unknown, @Req() req: AuthenticatedRequest) {
    return this.staffService.setOwnerAccount(id, ownerAccount, req.user);
  }

  /**
   * The CEO puts a call agent in a lane ('supply' or 'matchmaker'), or clears
   * it with null so he sees every list as before (owner decision 12 Dec 2026).
   */
  @Put(':id/call-lane')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'write')
  @RequireRoles('ceo')
  setCallLane(@Param('id') id: string, @Body('callLane') callLane: unknown, @Req() req: AuthenticatedRequest) {
    return this.staffService.setCallLane(id, callLane === undefined ? 'invalid' : callLane, req.user);
  }

  /** Work queue (owner decision 21 Dec 2026): the CEO any call agent, a Manager only his own tree. Team Lead and HR are refused. */
  @Put(':id/work-queue')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'write')
  @RequireRoles('ceo', 'manager')
  setWorkQueue(@Param('id') id: string, @Body('workQueue') workQueue: unknown, @Req() req: AuthenticatedRequest) {
    return this.staffService.setWorkQueue(id, workQueue, req.user);
  }

  /** Owner, 18 Dec 2026: your own name and email (every signed-in role). Declared before ':id/details'. */
  @Put('me/details')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('ceo', 'manager', 'team_lead', 'call_agent', 'field_agent', 'finance', 'hr', 'quality_auditor')
  updateMyDetails(@Body() body: { name?: unknown; email?: unknown }, @Req() req: AuthenticatedRequest) {
    return this.staffService.updateDetails(req.user.sub, body ?? {}, req.user);
  }

  /** Owner, 18 Dec 2026: the CEO and HR change a staff member's name and email. */
  @Put(':id/details')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('ceo', 'hr')
  updateDetails(@Param('id') id: string, @Body() body: { name?: unknown; email?: unknown }, @Req() req: AuthenticatedRequest) {
    return this.staffService.updateDetails(id, body ?? {}, req.user);
  }

  @Put(':id/call-routing-phone')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('ceo', 'manager', 'team_lead', 'call_agent', 'field_agent', 'finance', 'hr')
  setCallRoutingPhone(
    @Param('id') id: string,
    @Body('phone') phone: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.staffService.setCallRoutingPhone(id, phone, req.user);
  }

  @Post(':id/deactivate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'write')
  @RequireRoles('ceo', 'manager')
  deactivate(@Param('id') id: string, @Body('reason') reason: unknown, @Body('moveToStaffId') moveToStaffId: unknown, @Req() req: AuthenticatedRequest) {
    // 5 Dec (Manager plan S7): a Manager says why (kept in the audit log); the CEO may.
    return this.staffService.deactivateStaff(id, req.user, undefined, typeof reason === 'string' ? reason : undefined, typeof moveToStaffId === 'string' && moveToStaffId ? moveToStaffId : undefined);
  }

  /** Counts of what a call agent still holds, and who can take it (owner, 28 Dec 2026). */
  @Get(':id/open-work')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'read')
  @RequireRoles('ceo', 'manager')
  openWork(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.staffService.openWork(id, req.user);
  }

  /** "Move open work" on a switched-off account. CEO only. */
  @Post(':id/move-open-work')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'write')
  @RequireRoles('ceo')
  moveOpenWork(@Param('id') id: string, @Body('toStaffId') toStaffId: unknown, @Req() req: AuthenticatedRequest) {
    return this.staffService.moveOpenWorkOf(id, typeof toStaffId === 'string' ? toStaffId : '', req.user);
  }

  /**
   * "New temporary password" (rev 174–175): replaces "Resend invite" and the
   * reset link; ends any earlier temporary password. Never oneself; a Team
   * Lead for their own agents, a Manager below Manager in their own teams,
   * the CEO for anyone else. Shown once (never cached).
   */
  @Post(':id/temp-password')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard, RbacGuard, AuthThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @RequirePermission('staff', 'write')
  @RequireRoles('ceo', 'manager', 'team_lead')
  issueTempPassword(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.staffService.issueTempPassword(id, req.user);
  }

  /**
   * "Reset sign-in completely" (lost phone or authenticator): removes the
   * authenticator, ends every session, back to "Not signed in yet", and gives
   * a temporary password (shown once, never cached). Same people as above.
   */
  @Post(':id/reset-sign-in')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard, RbacGuard, AuthThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @RequirePermission('staff', 'write')
  @RequireRoles('ceo', 'manager', 'team_lead')
  resetSignIn(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.staffService.resetSignIn(id, req.user);
  }

  /** Reactivation gives a temporary password (shown once, never cached). */
  @Post(':id/reactivate')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard, RbacGuard, AuthThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @RequirePermission('staff', 'write')
  @RequireRoles('ceo', 'manager')
  reactivate(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.staffService.reactivateStaff(id, req.user);
  }

  @Post(':id/lock')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'write')
  @RequireRoles('ceo', 'manager')
  lock(
    @Param('id') id: string,
    @Body('reason') reason: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.staffService.lockStaff(id, req.user, reason);
  }

  @Post(':id/unlock')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('staff', 'write')
  @RequireRoles('ceo', 'manager', 'team_lead')
  unlock(
    @Param('id') id: string,
    @Body('reason') reason: string | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.staffService.unlockStaff(id, req.user, reason);
  }
}

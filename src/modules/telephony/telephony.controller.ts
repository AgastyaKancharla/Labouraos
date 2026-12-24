import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { TelephonyService } from './telephony.service';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { Public } from '../../common/rbac/public.decorator';

@Controller('telephony')
export class TelephonyController {
  constructor(private readonly telephonyService: TelephonyService) {}

  @Post('inbound')
  @Public('webhook: the sender is checked by its signature, not a staff login')
  async handleInboundWebhook(
    @Body() body: Record<string, unknown>,
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-telephony-signature') sig1?: string,
    @Headers('x-signature') sig2?: string,
  ) {
    const signature = sig1 || sig2;
    return this.telephonyService.handleInboundWebhook(body, signature, req.rawBody);
  }

  @Post('webhook/missed-call')
  @Public('webhook: the sender is checked by its signature, not a staff login')
  async handleMissedCallWebhook(
    @Body() body: Record<string, unknown>,
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-telephony-signature') sig1?: string,
    @Headers('x-signature') sig2?: string,
  ) {
    const signature = sig1 || sig2;
    return this.telephonyService.handleInboundWebhook(body, signature, req.rawBody);
  }

  @Get('callbacks')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('job_seeker', 'read')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  async getCallbackQueue(@Req() req: Request & { user: JwtPayload }, @Query('status') status?: string) {
    return this.telephonyService.getCallbackQueue({ status }, req.user);
  }

  /** 21 Nov fixes: the Team Lead's missed-call list (team + unassigned), grouped by number, with assign. */
  @Get('missed-calls')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('team_lead', 'manager', 'ceo')
  async missedCalls(
    @Req() req: Request & { user: JwtPayload },
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const statuses = ['waiting', 'nobody', 'with_agent', 'called_back', 'all'] as const;
    const day = (v?: string) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
    if (status !== undefined && !(statuses as readonly string[]).includes(status)) throw new BadRequestException('status must be waiting, nobody, with_agent, called_back or all');
    if ((from !== undefined && !day(from)) || (to !== undefined && !day(to))) throw new BadRequestException('from and to are days, YYYY-MM-DD');
    return this.telephonyService.missedCallList(req.user, { status: status as (typeof statuses)[number] | undefined, from: day(from), to: day(to) });
  }

  /** 22 Dec 2026: the Today | Yesterday strip above the Missed calls board; the same roles and scope as the list. Read-only. */
  @Get('missed-calls/summary')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('team_lead', 'manager', 'ceo')
  async missedCallsSummary(@Req() req: Request & { user: JwtPayload }) {
    return this.telephonyService.missedCallSummary(req.user);
  }

  /** 23 Dec 2026 (reach rule): the open missed callers, one row per person, with score, bucket and priority. Same roles and scope as the list. Read-only. */
  @Get('missed-calls/backlog')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('team_lead', 'manager', 'ceo')
  async missedCallsBacklog(@Req() req: Request & { user: JwtPayload }) {
    return this.telephonyService.missedCallBacklog(req.user);
  }

  @Post('callbacks/:id/assign')
  @UseGuards(JwtAuthGuard, RbacGuard)
  // The id is a missed call, not a job seeker: TelephonyService applies the
  // Team Lead's own team and the agent's own calls itself.
  @RequirePermission('job_seeker', 'write', 'service')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  async assignCallback(
    @Param('id') id: string,
    @Req() req: Request & { user: JwtPayload },
    @Body() body?: { staffId?: string },
  ) {
    const targetStaffId = body?.staffId || req.user.sub;
    return this.telephonyService.assignCallback(id, targetStaffId, req.user);
  }

  @Post('callbacks/:id/complete')
  @UseGuards(JwtAuthGuard, RbacGuard)
  // The id is a missed call, not a job seeker: TelephonyService applies the
  // Team Lead's own team and the agent's own calls itself.
  @RequirePermission('job_seeker', 'write', 'service')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  async completeCallback(@Param('id') id: string, @Req() req: Request & { user: JwtPayload }, @Body() body?: Record<string, unknown>) {
    return this.telephonyService.completeCallback(id, req.user, body && typeof body === 'object' ? body : undefined);
  }

  @Get('capacity')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('job_seeker', 'read')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  getCapacity() {
    return this.telephonyService.getCapacity();
  }
}

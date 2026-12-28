import { BadRequestException, Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { CallPlaceGuard } from '../call/call-access.guard';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { CallTabService } from './call-tab.service';

type AuthRequest = Request & { user: JwtPayload };
const actorOf = (req: AuthRequest) => ({ id: req.user.sub, role: req.user.role });

/** The Call tab for everyone who calls from the office (call agent, Team Lead, Manager, CEO). */
@Controller('call-tab')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
export class CallTabController {
  constructor(private readonly tab: CallTabService) {}

  /** A typed number: a known one comes back as whose it is (the screen calls through the record), any other is dialled. */
  @Post('dial')
  @HttpCode(200)
  dial(@Body() body: { phone?: unknown }, @Req() req: AuthRequest) {
    if (typeof body?.phone !== 'string' || body.phone.length > 30) throw new BadRequestException('Type a 10-digit mobile number');
    return this.tab.dial(actorOf(req), body.phone);
  }

  @Get('recent')
  recent(@Req() req: AuthRequest, @Query('missed') missed?: string) {
    return this.tab.recent(actorOf(req), { withMissed: missed !== 'none' });
  }

  /** Every open missed call of the signed-in agent, one row per person, newest first, paged (`offset`, `limit` ≤ 100, default 50). */
  @Get('missed')
  missedList(@Req() req: AuthRequest, @Query('offset') offset?: string, @Query('limit') limit?: string) {
    return this.tab.missedPeople(actorOf(req), Number(offset) || 0, Number(limit) || 50);
  }

  /** Every missed ring of the last 14 days handed to the signed-in person, returned or not (the Call page's history). */
  @Get('missed-log')
  missedLog(@Req() req: AuthRequest) {
    return this.tab.missedLog(actorOf(req));
  }

  /** "Call again" on a call-log row that is a number with no record: the server looks the number up; only the owner of the row. */
  @Post('recent/:callRecordId/redial')
  @HttpCode(200)
  redial(@Param('callRecordId') callRecordId: string, @Req() req: AuthRequest) {
    return this.tab.redial(actorOf(req), callRecordId);
  }

  /** "Register" on that row: a registration prefill reference (never the number). */
  @Post('recent/:callRecordId/prefill')
  @HttpCode(200)
  prefill(@Param('callRecordId') callRecordId: string, @Req() req: AuthRequest) {
    return this.tab.prefillOfCall(actorOf(req), callRecordId);
  }

  /** "Call again" on a missed call handed to this person. */
  @Post('missed/:callbackTaskId/call')
  @HttpCode(200)
  callMissed(@Param('callbackTaskId') callbackTaskId: string, @Req() req: AuthRequest) {
    return this.tab.callMissed(actorOf(req), callbackTaskId);
  }

  @Post('missed/:callbackTaskId/prefill')
  @HttpCode(200)
  prefillMissed(@Param('callbackTaskId') callbackTaskId: string, @Req() req: AuthRequest) {
    return this.tab.prefillOfMissed(actorOf(req), callbackTaskId);
  }

  /**
   * Owner, 19 Dec 2026: the number the browser phone dials to add a job seeker or a business (a vacancy's contact) to the
   * live call, so all three can talk. A Team Lead only for his own team's people and businesses (CallPlaceGuard, as for
   * POST /calls). Never cached; audited.
   */
  @Post('add-to-call')
  @HttpCode(200)
  @UseGuards(CallPlaceGuard)
  @Header('Cache-Control', 'no-store')
  addToCall(@Body() body: { subjectType?: unknown; subjectId?: unknown; vacancyId?: unknown }, @Req() req: AuthRequest) {
    const subjectType = typeof body?.subjectType === 'string' ? body.subjectType : '';
    const subjectId = typeof body?.subjectId === 'string' && body.subjectId.length <= 64 ? body.subjectId : '';
    const vacancyId = typeof body?.vacancyId === 'string' && body.vacancyId.length <= 64 ? body.vacancyId : null;
    if (!subjectId) throw new BadRequestException('subjectId is required');
    return this.tab.addToCall(actorOf(req), { subjectType, subjectId, vacancyId });
  }

  @Get('team')
  team(@Req() req: AuthRequest) {
    return this.tab.team(actorOf(req));
  }
}

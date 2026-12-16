import { BadRequestException, Body, Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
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
  recent(@Req() req: AuthRequest) {
    return this.tab.recent(actorOf(req));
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

  @Get('team')
  team(@Req() req: AuthRequest) {
    return this.tab.team(actorOf(req));
  }
}

import { BadRequestException, Body, Controller, Get, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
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

  @Get('team')
  team(@Req() req: AuthRequest) {
    return this.tab.team(actorOf(req));
  }
}

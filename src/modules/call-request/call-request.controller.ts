import { Body, Controller, Get, HttpCode, Param, Post, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { CallRequestService } from './call-request.service';

type AuthRequest = Request & { user: JwtPayload };
const actorOf = (req: AuthRequest) => ({ id: req.user.sub, role: req.user.role });

/**
 * "Ask call team to ring" and the Call requests list (owner, 22 Dec 2026). The chat handlers (call agents, Team Leads, Managers,
 * the CEO) press it; the call agents work the list. Nothing here sends a message to the person; no rupee amounts anywhere.
 */
@Controller('call-requests')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class CallRequestController {
  constructor(private readonly requests: CallRequestService) {}

  @Post()
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  ask(@Req() req: AuthRequest, @Body('conversationId') conversationId: unknown) {
    return this.requests.ask(actorOf(req), conversationId);
  }

  @Get()
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  list(@Req() req: AuthRequest) {
    return this.requests.list(actorOf(req));
  }

  @Post(':id/call')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  call(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.requests.call(actorOf(req), id);
  }
}

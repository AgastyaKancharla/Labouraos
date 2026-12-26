import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { queryText } from '../../common/http/plain-query';
import { AppChatConsoleService } from './app-chat-console.service';

type AuthRequest = Request & { user: JwtPayload };
const actorOf = (req: AuthRequest) => ({ id: req.user.sub, role: req.user.role });

/**
 * "App chats" in the office console (owner, 21 Dec 2026): the in-app chats handed to a person.
 * A call agent sees his own and the waiting ones nobody has; a Team Lead his team's, a Manager his
 * tree's, the CEO all (AppChatConsoleService.visibleWhere). Money is hidden from Managers by the
 * masking interceptor, like every answer.
 */
@Controller('app-chat')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class AppChatConsoleController {
  constructor(private readonly chats: AppChatConsoleService) {}

  @Get('conversations')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  list(@Req() req: AuthRequest, @Query('status') status?: string) {
    return this.chats.list(actorOf(req), queryText(status, 'status'));
  }

  @Get('unread')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  unread(@Req() req: AuthRequest) {
    return this.chats.unread(actorOf(req));
  }

  @Get('conversations/:id')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  thread(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.chats.thread(actorOf(req), id);
  }

  @Post('conversations/:id/take')
  @HttpCode(200)
  @RequireRoles('call_agent')
  take(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.chats.take(actorOf(req), id);
  }

  @Post('conversations/:id/assign')
  @HttpCode(200)
  @RequireRoles('team_lead', 'manager', 'ceo')
  assign(@Req() req: AuthRequest, @Param('id') id: string, @Body('staffId') staffId: unknown) {
    return this.chats.assign(actorOf(req), id, staffId);
  }

  @Post('conversations/:id/reply')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  reply(@Req() req: AuthRequest, @Param('id') id: string, @Body('text') text: unknown) {
    return this.chats.reply(actorOf(req), id, text);
  }

  @Post('conversations/:id/close')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  close(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.chats.close(actorOf(req), id);
  }
}

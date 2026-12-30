import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { CUSTOMER_API_PREFIX } from '../../common/customer-auth/customer-app.constants';
import { CurrentCustomer, CustomerRoute } from '../../common/customer-auth/customer-auth.decorators';
import type { CustomerPrincipal } from '../../common/customer-auth/customer-auth.guard';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import type { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { AppChatDeskService, AppChatService } from './app-chat.service';

type Body_ = Record<string, unknown>;
type Authed = Request & { user: JwtPayload };

/** The person's own chat on the Contact page (docs/customer-app-api.md §28). There is no chat id in the path: it is always theirs. */
@Controller(CUSTOMER_API_PREFIX)
export class CustomerChatController {
  constructor(private readonly chats: AppChatService) {}

  @Get('me/chat')
  @CustomerRoute()
  mine(@CurrentCustomer() me: CustomerPrincipal) {
    return this.chats.mine(me.accountId);
  }

  @Get('me/chat/unread')
  @CustomerRoute()
  unread(@CurrentCustomer() me: CustomerPrincipal) {
    return this.chats.unread(me.accountId);
  }

  @Post('me/chat/messages')
  @HttpCode(200)
  @CustomerRoute()
  send(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_) {
    return this.chats.send(me.accountId, body ?? {});
  }

  @Post('me/chat/person')
  @HttpCode(200)
  @CustomerRoute()
  person(@CurrentCustomer() me: CustomerPrincipal) {
    return this.chats.askForPerson(me.accountId);
  }

  @Post('me/chat/read')
  @HttpCode(200)
  @CustomerRoute()
  read(@CurrentCustomer() me: CustomerPrincipal) {
    return this.chats.read(me.accountId);
  }

  @Post('me/chat/close')
  @HttpCode(200)
  @CustomerRoute()
  close(@CurrentCustomer() me: CustomerPrincipal) {
    return this.chats.close(me.accountId);
  }

  @Post('me/chat/messages/:id/report')
  @HttpCode(200)
  @CustomerRoute()
  report(@CurrentCustomer() me: CustomerPrincipal, @Param('id') id: string) {
    return this.chats.report(me.accountId, id);
  }
}

/** The team's "App chats" page: call agents see the waiting chats and their own; leads, managers and the CEO see all. */
@Controller('app-chats')
@UseGuards(JwtAuthGuard, RbacGuard)
export class AppChatDeskController {
  constructor(private readonly desk: AppChatDeskService) {}

  private staff(req: Authed) {
    return { id: req.user.sub, role: req.user.role };
  }

  @Get()
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  list(@Req() req: Authed, @Query('view') view?: string) {
    return this.desk.list(this.staff(req), view);
  }

  @Get('waiting')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  waiting(@Req() req: Authed) {
    return this.desk.waiting(this.staff(req));
  }

  @Get('numbers')
  @RequireRoles('ceo')
  numbers(@Query('days') days?: string) {
    const n = Number(days);
    return this.desk.numbers([1, 7, 30, 90].includes(n) ? n : 7);
  }

  @Get(':id')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  one(@Req() req: Authed, @Param('id') id: string) {
    return this.desk.one(this.staff(req), id);
  }

  @Post(':id/take')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  take(@Req() req: Authed, @Param('id') id: string) {
    return this.desk.take(this.staff(req), id);
  }

  @Post(':id/reply')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  reply(@Req() req: Authed, @Param('id') id: string, @Body() body: Body_) {
    return this.desk.reply(this.staff(req), id, body ?? {});
  }

  @Post(':id/close')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  close(@Req() req: Authed, @Param('id') id: string, @Body() body: Body_) {
    return this.desk.close(this.staff(req), id, body ?? {});
  }
}

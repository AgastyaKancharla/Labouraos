import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { CUSTOMER_API_PREFIX } from '../../common/customer-auth/customer-app.constants';
import { CurrentCustomer, CustomerRoute } from '../../common/customer-auth/customer-auth.decorators';
import { CustomerPrincipal } from '../../common/customer-auth/customer-auth.guard';
import { queryText } from '../../common/http/plain-query';
import { AppChatService } from './app-chat.service';

type Body_ = Record<string, unknown>;

/**
 * The in-app chat (owner, 21 Dec 2026; docs/customer-app-api.md §24): a button bot first, then a person.
 * Every route needs a customer token; the profile id only picks among the caller's own profiles.
 */
@Controller(CUSTOMER_API_PREFIX)
export class AppChatController {
  constructor(private readonly chat: AppChatService) {}

  @Get('me/chat')
  @CustomerRoute()
  view(@CurrentCustomer() me: CustomerPrincipal, @Query('profileId') profileId?: string) {
    return this.chat.view(me.accountId, queryText(profileId, 'profileId'));
  }

  @Post('me/chat/start')
  @HttpCode(200)
  @CustomerRoute()
  start(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_) {
    return this.chat.start(me.accountId, body ?? {});
  }

  @Post('me/chat/tap')
  @HttpCode(200)
  @CustomerRoute()
  tap(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_) {
    return this.chat.tap(me.accountId, body ?? {});
  }

  @Post('me/chat/message')
  @HttpCode(200)
  @CustomerRoute()
  message(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_) {
    return this.chat.message(me.accountId, body ?? {});
  }

  @Get('me/chat/updates')
  @CustomerRoute()
  updates(@CurrentCustomer() me: CustomerPrincipal, @Query('profileId') profileId?: string, @Query('after') after?: string) {
    return this.chat.updates(me.accountId, queryText(profileId, 'profileId'), queryText(after, 'after'));
  }

  @Post('me/chat/close')
  @HttpCode(200)
  @CustomerRoute()
  close(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_) {
    return this.chat.close(me.accountId, body ?? {});
  }
}

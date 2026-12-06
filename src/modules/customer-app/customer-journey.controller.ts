import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { CUSTOMER_API_PREFIX } from '../../common/customer-auth/customer-app.constants';
import { CurrentCustomer, CustomerRoute } from '../../common/customer-auth/customer-auth.decorators';
import { CustomerPrincipal } from '../../common/customer-auth/customer-auth.guard';
import { CustomerJourneyService } from './customer-journey.service';
import { CustomerPaymentsService } from './customer-payments.service';

/**
 * Customer app v3 (owner, 6 Dec 2026): the job seeker's "My jobs" (journey, answering an offer in
 * the app) and "Payments" for every kind of profile (docs/customer-app-api.md §22). A profile id in
 * the path only picks among the caller's own profiles.
 */
@Controller(CUSTOMER_API_PREFIX)
export class CustomerJourneyController {
  constructor(
    private readonly journeys: CustomerJourneyService,
    private readonly payments: CustomerPaymentsService,
  ) {}

  @Get('me/profiles/:profileId/journey')
  @CustomerRoute()
  journey(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.journeys.journey(me.accountId, profileId);
  }

  /** Body { answer: 'yes' | 'no', reason?, confirmHit? }; "no" without confirmHit → 409 CONFIRM_HIT. */
  @Post('me/profiles/:profileId/interviews/:interviewId/reply')
  @CustomerRoute()
  @HttpCode(200)
  reply(
    @CurrentCustomer() me: CustomerPrincipal,
    @Param('profileId') profileId: string,
    @Param('interviewId') interviewId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.journeys.reply(me.accountId, profileId, interviewId, body ?? {});
  }

  @Get('me/profiles/:profileId/payments')
  @CustomerRoute()
  paymentsList(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.payments.payments(me.accountId, profileId);
  }
}

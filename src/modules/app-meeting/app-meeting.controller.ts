import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { CUSTOMER_API_PREFIX } from '../../common/customer-auth/customer-app.constants';
import { CurrentCustomer, CustomerRoute } from '../../common/customer-auth/customer-auth.decorators';
import { CustomerPrincipal } from '../../common/customer-auth/customer-auth.guard';
import { AppMeetingService } from './app-meeting.service';

/**
 * Paid interviews in the Laboura app (docs/customer-app-api.md §26). Off by default: every route answers 404 FEATURE_OFF until
 * the CEO turns on app_interviews (and app_jobs_and_people). A customer token is needed, and the profile id only picks among
 * the caller's own profiles.
 */
@Controller(CUSTOMER_API_PREFIX)
export class AppMeetingController {
  constructor(private readonly meetings: AppMeetingService) {}

  @Get('me/profiles/:profileId/matches')
  @CustomerRoute()
  matches(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.meetings.matches(me.accountId, profileId);
  }

  // ─── Business ─────────────────────────────────────────────────────────

  @Get('me/profiles/:profileId/vacancies/:vacancyId/matches/:ref/plans')
  @CustomerRoute()
  options(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('vacancyId') vacancyId: string, @Param('ref') ref: string) {
    return this.meetings.options(me.accountId, profileId, vacancyId, ref);
  }

  @Post('me/profiles/:profileId/vacancies/:vacancyId/matches/:ref/meeting')
  @CustomerRoute()
  @HttpCode(200)
  start(
    @CurrentCustomer() me: CustomerPrincipal,
    @Param('profileId') profileId: string,
    @Param('vacancyId') vacancyId: string,
    @Param('ref') ref: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.meetings.start(me.accountId, profileId, vacancyId, ref, body);
  }

  @Post('me/profiles/:profileId/meetings/:meetingId/times')
  @CustomerRoute()
  @HttpCode(200)
  offerTimes(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('meetingId') meetingId: string, @Body() body: Record<string, unknown>) {
    return this.meetings.offerTimes(me.accountId, profileId, meetingId, body);
  }

  @Delete('me/profiles/:profileId/meetings/:meetingId')
  @CustomerRoute()
  cancel(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('meetingId') meetingId: string) {
    return this.meetings.cancel(me.accountId, profileId, meetingId);
  }

  // ─── Job seeker ───────────────────────────────────────────────────────

  @Post('me/profiles/:profileId/meetings/:meetingId/accept')
  @CustomerRoute()
  @HttpCode(200)
  accept(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('meetingId') meetingId: string, @Body() body: Record<string, unknown>) {
    return this.meetings.accept(me.accountId, profileId, meetingId, body);
  }

  @Post('me/profiles/:profileId/meetings/:meetingId/decline')
  @CustomerRoute()
  @HttpCode(200)
  decline(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('meetingId') meetingId: string, @Body() body: Record<string, unknown>) {
    return this.meetings.decline(me.accountId, profileId, meetingId, body);
  }

  /** "None of these times suit me": body { freeTimes: [{ date, part }] } (docs §30.7, switch app_requests). */
  @Post('me/profiles/:profileId/meetings/:meetingId/free-times')
  @CustomerRoute()
  @HttpCode(200)
  freeTimes(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('meetingId') meetingId: string, @Body() body: Record<string, unknown>) {
    return this.meetings.sendFreeTimes(me.accountId, profileId, meetingId, body);
  }

  // ─── Both ─────────────────────────────────────────────────────────────

  @Post('me/profiles/:profileId/meetings/:meetingId/answer')
  @CustomerRoute()
  @HttpCode(200)
  answer(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('meetingId') meetingId: string, @Body() body: Record<string, unknown>) {
    return this.meetings.answer(me.accountId, profileId, meetingId, body);
  }
}

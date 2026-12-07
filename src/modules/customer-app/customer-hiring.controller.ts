import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { CUSTOMER_API_PREFIX } from '../../common/customer-auth/customer-app.constants';
import { CurrentCustomer, CustomerRoute } from '../../common/customer-auth/customer-auth.decorators';
import { CustomerPrincipal } from '../../common/customer-auth/customer-auth.guard';
import { CustomerHiringService } from './customer-hiring.service';
import { CustomerAgreementService } from './customer-agreement.service';

type Body_ = Record<string, unknown>;

/**
 * Customer app v3, business side (owner, 6 Dec 2026; docs/customer-app-api.md §22): Hiring tab,
 * vacancy page, the owner's edit / confirm / close, My staff and Team. Every route needs a
 * customer token and works only on the caller's own business (the profile id only picks among
 * his own profiles).
 */
@Controller(CUSTOMER_API_PREFIX)
export class CustomerHiringController {
  constructor(
    private readonly hiring: CustomerHiringService,
    private readonly agreements: CustomerAgreementService,
  ) {}

  /** The owner's signed agreement: date, version, the numbers that bind him and a signed link to the copy (7 Dec 2026). */
  @Get('me/profiles/:profileId/agreement')
  @CustomerRoute()
  agreement(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.agreements.agreement(me.accountId, profileId);
  }

  @Get('me/profiles/:profileId/hiring')
  @CustomerRoute()
  hiringTab(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.hiring.hiring(me.accountId, profileId);
  }

  @Get('me/profiles/:profileId/vacancies/:vacancyId')
  @CustomerRoute()
  vacancy(
    @CurrentCustomer() me: CustomerPrincipal,
    @Param('profileId') profileId: string,
    @Param('vacancyId') vacancyId: string,
    @Query('pastBefore') pastBefore?: string,
  ) {
    return this.hiring.vacancy(me.accountId, profileId, vacancyId, { pastBefore });
  }

  /** The owner changes his vacancy (M2: a confirmed one waits for his confirmation again). */
  @Patch('me/profiles/:profileId/vacancies/:vacancyId')
  @CustomerRoute()
  editVacancy(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('vacancyId') vacancyId: string, @Body() body: Body_) {
    return this.hiring.editVacancy(me.accountId, profileId, vacancyId, body ?? {});
  }

  /** The contact person confirms the vacancy's current details, after a fresh step-up `confirm_vacancy`. */
  @Post('me/profiles/:profileId/vacancies/:vacancyId/confirm')
  @CustomerRoute()
  @HttpCode(200)
  confirmVacancy(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('vacancyId') vacancyId: string, @Body() body: Body_) {
    return this.hiring.confirmVacancy(me.accountId, me.sessionId, profileId, vacancyId, body ?? {});
  }

  /** The owner closes his vacancy with a reason; its upcoming interviews are cancelled (no hit). */
  @Post('me/profiles/:profileId/vacancies/:vacancyId/close')
  @CustomerRoute()
  @HttpCode(200)
  closeVacancy(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('vacancyId') vacancyId: string, @Body() body: Body_) {
    return this.hiring.closeVacancy(me.accountId, profileId, vacancyId, body ?? {});
  }

  @Get('me/profiles/:profileId/staff')
  @CustomerRoute()
  staff(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.hiring.staff(me.accountId, profileId);
  }

  @Get('me/profiles/:profileId/team')
  @CustomerRoute()
  team(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.hiring.team(me.accountId, profileId);
  }

  @Delete('me/profiles/:profileId/team/:memberProfileId')
  @CustomerRoute()
  removeMember(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('memberProfileId') memberProfileId: string) {
    return this.hiring.removeMember(me.accountId, profileId, memberProfileId);
  }
}

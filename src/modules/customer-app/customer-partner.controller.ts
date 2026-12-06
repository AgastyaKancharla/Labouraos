import { Controller, Get, Param } from '@nestjs/common';
import { CUSTOMER_API_PREFIX } from '../../common/customer-auth/customer-app.constants';
import { CurrentCustomer, CustomerRoute } from '../../common/customer-auth/customer-auth.decorators';
import { CustomerPrincipal } from '../../common/customer-auth/customer-auth.guard';
import { CustomerPartnerService } from './customer-partner.service';

/**
 * Customer app v3 (owner, 6 Dec 2026): a referral partner's "My referrals" and "Earnings"
 * (docs/customer-app-api.md §22). Partner profiles only (another kind: 400 PROFILE_KIND_MISMATCH).
 */
@Controller(CUSTOMER_API_PREFIX)
export class CustomerPartnerController {
  constructor(private readonly partners: CustomerPartnerService) {}

  @Get('me/profiles/:profileId/referrals')
  @CustomerRoute()
  referrals(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.partners.referrals(me.accountId, profileId);
  }

  @Get('me/profiles/:profileId/earnings')
  @CustomerRoute()
  earnings(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.partners.earnings(me.accountId, profileId);
  }
}

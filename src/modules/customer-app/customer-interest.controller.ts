import { Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { CUSTOMER_API_PREFIX } from '../../common/customer-auth/customer-app.constants';
import { CurrentCustomer, CustomerRoute } from '../../common/customer-auth/customer-auth.decorators';
import { CustomerPrincipal } from '../../common/customer-auth/customer-auth.guard';
import { CustomerInterestService } from './customer-interest.service';

/**
 * "Jobs for me", "People for my vacancy" and "Interested" in the Laboura app (docs/customer-app-api.md §24). Off by
 * default: every route answers 404 FEATURE_OFF until the CEO turns on the switch app_jobs_and_people. A customer token
 * is needed and the profile id only picks among the caller's own profiles.
 */
@Controller(CUSTOMER_API_PREFIX)
export class CustomerInterestController {
  constructor(private readonly interests: CustomerInterestService) {}

  // ─── Job seeker ───────────────────────────────────────────────────────

  @Get('me/profiles/:profileId/suitable-jobs')
  @CustomerRoute()
  suitableJobs(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Query('page') page?: string) {
    return this.interests.suitableJobs(me.accountId, profileId, page);
  }

  @Post('me/profiles/:profileId/suitable-jobs/:jobId/interest')
  @CustomerRoute()
  @HttpCode(200)
  sayJobInterest(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('jobId') jobId: string) {
    return this.interests.sayJobInterest(me.accountId, profileId, jobId);
  }

  @Delete('me/profiles/:profileId/suitable-jobs/:jobId/interest')
  @CustomerRoute()
  withdrawJobInterest(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('jobId') jobId: string) {
    return this.interests.withdrawJobInterest(me.accountId, profileId, jobId);
  }

  /** "No, thanks" to a business that picked him (docs §30.2). Never a hit. */
  @Post('me/profiles/:profileId/suitable-jobs/:jobId/no')
  @CustomerRoute()
  @HttpCode(200)
  noToJob(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('jobId') jobId: string) {
    return this.interests.sayNo(me.accountId, profileId, jobId, null, true);
  }

  @Delete('me/profiles/:profileId/suitable-jobs/:jobId/no')
  @CustomerRoute()
  undoNoToJob(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('jobId') jobId: string) {
    return this.interests.sayNo(me.accountId, profileId, jobId, null, false);
  }

  // ─── Business ─────────────────────────────────────────────────────────

  /** Counts for my live vacancies: who suits, who wants the job, whom I tapped, both. */
  @Get('me/profiles/:profileId/people-counts')
  @CustomerRoute()
  peopleCounts(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.interests.peopleCounts(me.accountId, profileId);
  }

  @Get('me/profiles/:profileId/vacancies/:vacancyId/suitable-people')
  @CustomerRoute()
  suitablePeople(
    @CurrentCustomer() me: CustomerPrincipal,
    @Param('profileId') profileId: string,
    @Param('vacancyId') vacancyId: string,
    @Query('page') page?: string,
    @Query('applied') applied?: string,
  ) {
    return this.interests.suitablePeople(me.accountId, profileId, vacancyId, page, applied);
  }

  /** "People who applied" (docs §30.2, switch app_pay_to_apply): ?sort=match|nearest|experience. */
  @Get('me/profiles/:profileId/vacancies/:vacancyId/applied')
  @CustomerRoute()
  applied(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('vacancyId') vacancyId: string, @Query('sort') sort?: string) {
    return this.interests.applied(me.accountId, profileId, vacancyId, sort);
  }

  @Get('me/profiles/:profileId/vacancies/:vacancyId/suitable-people/:ref')
  @CustomerRoute()
  person(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('vacancyId') vacancyId: string, @Param('ref') ref: string) {
    return this.interests.person(me.accountId, profileId, vacancyId, ref);
  }

  @Post('me/profiles/:profileId/vacancies/:vacancyId/suitable-people/:ref/no')
  @CustomerRoute()
  @HttpCode(200)
  noToPerson(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('vacancyId') vacancyId: string, @Param('ref') ref: string) {
    return this.interests.sayNo(me.accountId, profileId, vacancyId, ref, true);
  }

  @Delete('me/profiles/:profileId/vacancies/:vacancyId/suitable-people/:ref/no')
  @CustomerRoute()
  undoNoToPerson(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('vacancyId') vacancyId: string, @Param('ref') ref: string) {
    return this.interests.sayNo(me.accountId, profileId, vacancyId, ref, false);
  }

  @Post('me/profiles/:profileId/vacancies/:vacancyId/suitable-people/:ref/interest')
  @CustomerRoute()
  @HttpCode(200)
  sayPersonInterest(
    @CurrentCustomer() me: CustomerPrincipal,
    @Param('profileId') profileId: string,
    @Param('vacancyId') vacancyId: string,
    @Param('ref') ref: string,
  ) {
    return this.interests.sayPersonInterest(me.accountId, profileId, vacancyId, ref);
  }

  @Delete('me/profiles/:profileId/vacancies/:vacancyId/suitable-people/:ref/interest')
  @CustomerRoute()
  withdrawPersonInterest(
    @CurrentCustomer() me: CustomerPrincipal,
    @Param('profileId') profileId: string,
    @Param('vacancyId') vacancyId: string,
    @Param('ref') ref: string,
  ) {
    return this.interests.withdrawPersonInterest(me.accountId, profileId, vacancyId, ref);
  }
}

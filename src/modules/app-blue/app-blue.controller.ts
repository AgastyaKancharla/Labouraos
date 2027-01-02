import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CUSTOMER_API_PREFIX } from '../../common/customer-auth/customer-app.constants';
import { CurrentCustomer, CustomerRoute } from '../../common/customer-auth/customer-auth.decorators';
import { CustomerPrincipal } from '../../common/customer-auth/customer-auth.guard';
import { Public } from '../../common/rbac/public.decorator';
import { CustomerHomeService } from '../customer-app/customer-home.service';
import { AppApplicationsService } from './app-applications.service';
import { AppApplyService } from './app-apply.service';
import { AppCallsService } from './app-calls.service';
import { AppJobsService } from './app-jobs.service';
import { AppLegalService } from './app-legal.service';
import { AppPermissionsService } from './app-permissions.service';
import { AppPhotoService } from './app-photo.service';
import { AppRequestsService } from './app-requests.service';

type Json = Record<string, unknown>;
type Upload = { buffer: Buffer; mimetype: string } | undefined;
const PHOTO = { limits: { fileSize: 5 * 1024 * 1024 } };

/**
 * The new Laboura app (docs/customer-app-api.md §30). Each group has its own switch, off by default: 404 FEATURE_OFF. A customer token
 * is needed (but for the public text), and a profile id only picks among the caller's own profiles.
 */
@Controller(CUSTOMER_API_PREFIX)
export class AppBlueController {
  constructor(
    private readonly permissions: AppPermissionsService,
    private readonly legal: AppLegalService,
    private readonly photos: AppPhotoService,
    private readonly apply: AppApplyService,
    private readonly applications: AppApplicationsService,
    private readonly jobs: AppJobsService,
    private readonly requests: AppRequestsService,
    private readonly calls: AppCallsService,
    private readonly homes: CustomerHomeService,
  ) {}

  // ─── §30.2 Before and after applying ──────────────────────────────────

  @Get('me/profiles/:profileId/apply-status')
  @CustomerRoute()
  applyStatus(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string) {
    return this.apply.status(me.accountId, id);
  }

  @Get('me/profiles/:profileId/apply-terms')
  @CustomerRoute()
  applyTerms(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string) {
    return this.apply.terms(me.accountId, id);
  }

  @Post('me/profiles/:profileId/apply-fee')
  @CustomerRoute()
  @HttpCode(200)
  applyFee(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @Body() body: Json) {
    return this.apply.pay(me.accountId, me.sessionId, id, body);
  }

  @Post('me/profiles/:profileId/id-check/selfie')
  @CustomerRoute()
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('photo', PHOTO))
  selfie(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @UploadedFile() photo: Upload, @Body() body: Json) {
    return this.apply.selfie(me.accountId, id, photo, body);
  }

  @Post('me/profiles/:profileId/id-check/aadhaar-qr')
  @CustomerRoute()
  @HttpCode(200)
  aadhaarQr(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @Body() body: Json) {
    return this.apply.aadhaarQr(me.accountId, id, body);
  }

  @Post('me/profiles/:profileId/id-check/other-id/capture-nonce')
  @CustomerRoute()
  @HttpCode(200)
  otherIdNonce(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string) {
    return this.apply.otherIdNonce(me.accountId, id);
  }

  @Post('me/profiles/:profileId/id-check/other-id')
  @CustomerRoute()
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('photo', PHOTO))
  otherId(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @UploadedFile() photo: Upload, @Body() body: Json) {
    return this.apply.otherId(me.accountId, id, photo, body);
  }

  @Get('me/profiles/:profileId/applications')
  @CustomerRoute()
  listApplications(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string) {
    return this.applications.list(me.accountId, id);
  }

  @Delete('me/profiles/:profileId/applications/:jobId')
  @CustomerRoute()
  takeBack(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @Param('jobId') jobId: string) {
    return this.applications.takeBack(me.accountId, id, jobId);
  }

  @Get('me/profiles/:profileId/home-counts')
  @CustomerRoute()
  homeCounts(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string) {
    return this.applications.homeCounts(me.accountId, id);
  }

  // ─── §30.3 Photo ──────────────────────────────────────────────────────

  @Get('me/profiles/:profileId/photo')
  @CustomerRoute()
  photo(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string) {
    return this.photos.state(me.accountId, id);
  }

  @Post('me/profiles/:profileId/photo')
  @CustomerRoute()
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('photo', PHOTO))
  addPhoto(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @UploadedFile() photo: Upload) {
    return this.photos.add(me.accountId, id, photo?.buffer);
  }

  @Delete('me/profiles/:profileId/photo')
  @CustomerRoute()
  removePhoto(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string) {
    return this.photos.remove(me.accountId, id);
  }

  // ─── §30.4 Permissions ────────────────────────────────────────────────

  @Get('me/app-permissions/account')
  @CustomerRoute()
  accountPermission(@CurrentCustomer() me: CustomerPrincipal, @Query('lang') lang?: string) {
    return this.permissions.accountState(me.accountId, lang);
  }

  @Post('me/app-permissions/account')
  @CustomerRoute()
  @HttpCode(200)
  setAccountPermission(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Json, @Query('lang') lang?: string) {
    return this.permissions.setAccount(me.accountId, me.sessionId, body, lang);
  }

  @Get('me/profiles/:profileId/app-permissions')
  @CustomerRoute()
  listPermissions(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @Query('lang') lang?: string) {
    return this.permissions.list(me.accountId, id, lang);
  }

  @Post('me/profiles/:profileId/app-permissions/:permission')
  @CustomerRoute()
  @HttpCode(200)
  setPermission(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @Param('permission') permission: string, @Body() body: Json, @Query('lang') lang?: string) {
    return this.permissions.set(me.accountId, me.sessionId, id, permission, body, lang);
  }

  // ─── §30.5 The app's own legal texts ──────────────────────────────────

  @Get('app-legal/:key')
  @Public('the new app\'s public legal texts (draft 2.0), filled with public company details; no personal data')
  legalText(@Param('key') key: string) {
    return this.legal.document(key);
  }

  @Get('me/profiles/:profileId/app-legal')
  @CustomerRoute()
  legalStatus(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string) {
    return this.legal.status(me.accountId, id);
  }

  @Post('me/profiles/:profileId/app-legal/agreement')
  @CustomerRoute()
  @HttpCode(200)
  signAgreement(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @Body() body: Json) {
    return this.legal.signAgreement(me.accountId, me.sessionId, id, body);
  }

  // ─── §30.6 Call through Laboura ───────────────────────────────────────

  @Get('me/profiles/:profileId/meetings/:meetingId/call')
  @CustomerRoute()
  callState(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @Param('meetingId') meetingId: string) {
    return this.calls.state(me.accountId, id, meetingId);
  }

  @Post('me/profiles/:profileId/meetings/:meetingId/call')
  @CustomerRoute()
  @HttpCode(200)
  call(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @Param('meetingId') meetingId: string) {
    return this.calls.call(me.accountId, id, meetingId);
  }

  // ─── §30.7 Requests ───────────────────────────────────────────────────

  @Get('me/profiles/:profileId/complaints')
  @CustomerRoute()
  complaints(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string) {
    return this.requests.listComplaints(me.accountId, id);
  }

  @Post('me/profiles/:profileId/complaints')
  @CustomerRoute()
  complain(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @Body() body: Json) {
    return this.requests.complain(me.accountId, id, body);
  }

  @Post('me/profiles/:profileId/complaints/:complaintId/say')
  @CustomerRoute()
  @HttpCode(200)
  sayOnComplaint(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @Param('complaintId') complaintId: string, @Body() body: Json) {
    return this.requests.sayOnComplaint(me.accountId, id, complaintId, body);
  }

  @Get('me/profiles/:profileId/money-back')
  @CustomerRoute()
  moneyBack(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string) {
    return this.requests.moneyBack(me.accountId, id, this.homes);
  }

  @Post('me/profiles/:profileId/money-back')
  @CustomerRoute()
  @HttpCode(200)
  askMoneyBack(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string) {
    return this.requests.askMoneyBack(me.accountId, id, this.homes);
  }

  @Post('me/profiles/:profileId/not-me')
  @CustomerRoute()
  @HttpCode(200)
  notMe(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string) {
    return this.requests.notMe(me.accountId, id);
  }

  @Post('me/profiles/:profileId/workers/:placementId/joined')
  @CustomerRoute()
  @HttpCode(200)
  joined(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @Param('placementId') placementId: string, @Body() body: Json) {
    return this.requests.joined(me.accountId, id, placementId, body);
  }

  // ─── §30.8 All jobs ───────────────────────────────────────────────────

  /** Counts of open jobs around a place, for the sign-up. The place comes in the body, never in the address. */
  @Post('me/open-jobs/summary')
  @CustomerRoute()
  @HttpCode(200)
  jobSummary(@CurrentCustomer() _me: CustomerPrincipal, @Body() body: Json) {
    return this.jobs.summary(body);
  }

  @Get('me/profiles/:profileId/open-jobs')
  @CustomerRoute()
  openJobs(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @Query() query: Json) {
    return this.jobs.list(me.accountId, id, query);
  }

  @Get('me/profiles/:profileId/open-jobs/:jobId')
  @CustomerRoute()
  openJob(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @Param('jobId') jobId: string) {
    return this.jobs.job(me.accountId, id, jobId);
  }

  @Get('me/profiles/:profileId/open-jobs/:jobId/business')
  @CustomerRoute()
  openJobBusiness(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') id: string, @Param('jobId') jobId: string) {
    return this.jobs.business(me.accountId, id, jobId);
  }
}

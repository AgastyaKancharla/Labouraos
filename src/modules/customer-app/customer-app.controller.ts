import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { Request, Response } from 'express';
import { CUSTOMER_API_PREFIX } from '../../common/customer-auth/customer-app.constants';
import { CurrentCustomer, CustomerRoute } from '../../common/customer-auth/customer-auth.decorators';
import { CustomerPrincipal } from '../../common/customer-auth/customer-auth.guard';
import { requestContext } from '../customer-account/customer-request-context';
import { CustomerHomeService } from './customer-home.service';
import { CustomerRegistrationService } from './customer-registration.service';
import { CustomerRequestsService } from './customer-requests.service';
import { CustomerOptionsService } from './customer-options.service';
import { CustomerWorkersService } from './customer-workers.service';
import { CustomerReferralLeadsService } from './customer-referral-leads.service';
import { CustomerFirstHireService } from './customer-first-hire.service';
import { CustomerReuseService } from './customer-reuse.service';
import { CustomerInterviewChangeService } from './customer-interview-change.service';
import { CustomerProfileDetailsService } from './customer-profile-details.service';
import { CustomerPermissionsService } from './customer-permissions.service';
import { CustomerPhoneChangeService } from './customer-phone-change.service';
import { CustomerShopSearchService } from './customer-shop-search.service';
import { CustomerSelfDeletionService } from './customer-self-deletion.service';

type Body_ = Record<string, unknown>;

/**
 * The signed-in customer's own sign-ups, profiles and requests
 * (docs/customer-app-api.md §4 to §11). Every route needs a customer token;
 * a profile id in the path only picks among the caller's own profiles.
 */
@Controller(CUSTOMER_API_PREFIX)
export class CustomerAppController {
  constructor(
    private readonly registration: CustomerRegistrationService,
    private readonly homes: CustomerHomeService,
    private readonly requests: CustomerRequestsService,
    private readonly options: CustomerOptionsService,
    private readonly workerReports: CustomerWorkersService,
    private readonly leads: CustomerReferralLeadsService,
    private readonly firstHire: CustomerFirstHireService,
    private readonly reuse: CustomerReuseService,
    private readonly interviewChanges: CustomerInterviewChangeService,
    private readonly profileDetails: CustomerProfileDetailsService,
    private readonly phoneChange: CustomerPhoneChangeService,
    private readonly permissions: CustomerPermissionsService,
    private readonly shops: CustomerShopSearchService,
    private readonly selfDeletion: CustomerSelfDeletionService,
  ) {}

  /** "Edit my details" (owner, 6 Dec 2026): the profile's own details and which are locked, and why. */
  @Get('me/profiles/:profileId/details')
  @CustomerRoute()
  details(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.profileDetails.details(me.accountId, profileId);
  }

  /** Change some of them (locked ones: 409 FIELD_LOCKED; the same value sent back is ignored). */
  @Patch('me/profiles/:profileId/details')
  @CustomerRoute()
  updateDetails(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Body() body: Body_) {
    return this.profileDetails.update(me.accountId, profileId, body ?? {});
  }

  /** Change my mobile (owner, 6 Dec 2026): after a step-up `change_phone` on the current number, a code to the new one. */
  @Post('me/phone-change/send')
  @CustomerRoute()
  @HttpCode(200)
  sendPhoneChange(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_, @Req() req: Request) {
    return this.phoneChange.send(me.accountId, me.sessionId, body ?? {}, requestContext(req));
  }

  /** "I don't have my old number" (6 Dec 2026): no step-up; a code to the new number. */
  @Post('me/phone-change/lost-old/send')
  @CustomerRoute()
  @HttpCode(200)
  sendLostOldPhoneChange(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_, @Req() req: Request) {
    return this.phoneChange.lostOldSend(me.accountId, body ?? {}, requestContext(req));
  }

  /** The new number proved: an agent calls it to check and change the number (nothing is swapped here). */
  @Post('me/phone-change/lost-old/verify')
  @CustomerRoute()
  @HttpCode(200)
  verifyLostOldPhoneChange(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_, @Req() req: Request) {
    return this.phoneChange.lostOldVerify(me.accountId, body ?? {}, requestContext(req));
  }

  /** The new number's code: the account and its records move to the new number. */
  @Post('me/phone-change/verify')
  @CustomerRoute()
  @HttpCode(200)
  verifyPhoneChange(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_, @Req() req: Request) {
    return this.phoneChange.verify(me.accountId, me.sessionId, body ?? {}, requestContext(req));
  }

  /** "Welcome back: shall we use the same details?" — name and place from one of my own profiles (2 Dec 2026). */
  @Get('me/profiles/:profileId/reuse-details')
  @CustomerRoute()
  reuseDetails(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.reuse.details(me.accountId, profileId);
  }

  /** The business's own ₹499 first hire: plan, payment, refund window, the guarantee (owner, 1–2 Dec 2026). */
  @Get('me/profiles/:profileId/first-hire')
  @CustomerRoute()
  firstHireStatus(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.firstHire.status(me.accountId, profileId);
  }

  /** ₹499 ('starter', company policy) or 15% with the guarantee ('guarantee'), before the first person is selected. */
  @Post('me/profiles/:profileId/first-hire/plan')
  @CustomerRoute()
  @HttpCode(200)
  firstHirePlan(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Body() body: Body_) {
    return this.firstHire.choosePlan(me.accountId, profileId, body ?? {});
  }

  /** Pay the ₹499 in the app: the UPI link and QR (a request still waiting is shown again, never doubled). */
  @Post('me/profiles/:profileId/first-hire/pay')
  @CustomerRoute()
  @HttpCode(200)
  firstHirePay(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.firstHire.pay(me.accountId, profileId);
  }

  /** Add the guarantee to a ₹499 first hire (15% less the ₹499), while the worker is still in the job. */
  @Post('me/profiles/:profileId/first-hire/add-guarantee')
  @CustomerRoute()
  @HttpCode(200)
  firstHireAddGuarantee(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.firstHire.addGuarantee(me.accountId, profileId);
  }

  /** Areas by name, phases and layouts too: `?q=jp nagar&lat=&lng=` (the point only puts the near ones first). */
  @Get('me/places')
  @CustomerRoute()
  places(@Query('q') q?: string, @Query('lat') lat?: string, @Query('lng') lng?: string) {
    return this.options.places(q, lat, lng);
  }

  /** The named areas around a point, nearest first: what "up to 5 km" covers. */
  @Get('me/places/around')
  @CustomerRoute()
  placesAround(@Query('lat') lat?: string, @Query('lng') lng?: string) {
    return this.options.placesAround(lat, lng);
  }

  /** Business sign-up (27 Dec 2026): shops on Google by name, near the point if one is given. */
  @Post('me/shop-search')
  @CustomerRoute()
  @HttpCode(200)
  shopSearch(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_) {
    return this.shops.search(me.accountId, body ?? {});
  }

  /** The picked shop's address and pin, for the owner to check and correct. */
  @Post('me/shop-search/pick')
  @CustomerRoute()
  @HttpCode(200)
  shopPick(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_) {
    return this.shops.pick(me.accountId, body ?? {});
  }

  @Get('me/form-options')
  @CustomerRoute()
  formOptions() {
    return this.options.formOptions();
  }

  @Get('me/profiles/:profileId/documents')
  @CustomerRoute()
  documents(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.options.documents(me.accountId, profileId);
  }

  @Get('me/profiles/:profileId/documents/:kind')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @CustomerRoute()
  document(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('kind') kind: string) {
    return this.options.document(me.accountId, profileId, kind);
  }

  /** The current terms for this profile and whether this person accepted them (rev 176). */
  @Get('me/profiles/:profileId/legal')
  @CustomerRoute()
  legal(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Query('lang') lang?: string) {
    return this.options.legalDocument(me.accountId, profileId, lang);
  }

  /** "We've updated our terms" → Accept by OTP (step-up 'accept_terms'). */
  @Post('me/profiles/:profileId/legal/accept')
  @HttpCode(200)
  @CustomerRoute()
  acceptLegal(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Body() body: Body_) {
    return this.options.acceptLegal(me.accountId, me.sessionId, profileId, body ?? {});
  }

  /** Me → Privacy → My permissions: the six permissions, what each means and whether it is given now. */
  @Get('me/profiles/:profileId/permissions')
  @CustomerRoute()
  permissionList(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.permissions.list(me.accountId, profileId);
  }

  /** Take one back or give it again (step-up 'permissions' first). Body: { given: boolean }. */
  @Post('me/profiles/:profileId/permissions/:purpose')
  @HttpCode(200)
  @CustomerRoute()
  setPermission(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('purpose') purpose: string, @Body() body: Body_) {
    return this.permissions.set(me.accountId, me.sessionId, profileId, purpose, body?.given);
  }

  @Post('me/signups')
  @CustomerRoute()
  async startSignup(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_, @Res({ passthrough: true }) res: Response) {
    const result = await this.registration.startSignup(me.accountId, body ?? {});
    res.status(result.created ? 201 : 200);
    return result.body;
  }

  @Post('me/register/age-check')
  @HttpCode(200)
  @CustomerRoute()
  ageCheck(@Body() body: Body_) {
    return this.registration.ageCheck(body ?? {});
  }

  @Post('me/register/job-seeker')
  @CustomerRoute()
  registerJobSeeker(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_, @Req() req: Request) {
    return this.registration.registerJobSeeker(me.accountId, body ?? {}, requestContext(req));
  }

  @Post('me/register/business')
  @CustomerRoute()
  registerBusiness(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_, @Req() req: Request) {
    return this.registration.registerBusiness(me.accountId, body ?? {}, requestContext(req));
  }

  @Post('me/register/referral')
  @CustomerRoute()
  registerReferral(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_, @Req() req: Request) {
    return this.registration.registerReferral(me.accountId, body ?? {}, requestContext(req));
  }

  @Post('me/profiles/:profileId/links')
  @CustomerRoute()
  issueLink(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Body() body: Body_) {
    return this.requests.issueLink(me.accountId, profileId, body ?? {});
  }

  /** 4 Dec 2026: "Ask to change the time" on an upcoming interview: a follow-up task for the agent. */
  @Post('me/profiles/:profileId/interviews/:interviewId/time-change-request')
  @CustomerRoute()
  askTimeChange(
    @CurrentCustomer() me: CustomerPrincipal,
    @Param('profileId') profileId: string,
    @Param('interviewId') interviewId: string,
    @Body() body: Body_,
  ) {
    return this.interviewChanges.requestTimeChange(me.accountId, profileId, interviewId, body ?? {});
  }

  @Get('me/profiles/:profileId/home')
  @CustomerRoute()
  home(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.homes.home(me.accountId, profileId);
  }

  /** The business's own shifts (17 Nov): the owner adds, changes and removes them; a vacancy picks one. */
  @Get('me/profiles/:profileId/shifts')
  @CustomerRoute()
  shifts(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.requests.listShifts(me.accountId, profileId);
  }

  @Post('me/profiles/:profileId/shifts')
  @CustomerRoute()
  addShift(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Body() body: Body_) {
    return this.requests.addShift(me.accountId, profileId, body ?? {});
  }

  @Patch('me/profiles/:profileId/shifts/:shiftId')
  @CustomerRoute()
  changeShift(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('shiftId') shiftId: string, @Body() body: Body_) {
    return this.requests.changeShift(me.accountId, profileId, shiftId, body ?? {});
  }

  @Delete('me/profiles/:profileId/shifts/:shiftId')
  @HttpCode(204)
  @CustomerRoute()
  async removeShift(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('shiftId') shiftId: string): Promise<void> {
    await this.requests.removeShift(me.accountId, profileId, shiftId);
  }

  @Post('me/profiles/:profileId/vacancy-drafts')
  @CustomerRoute()
  createDraft(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Body() body: Body_) {
    return this.requests.createDraft(me.accountId, profileId, body ?? {});
  }

  @Patch('me/profiles/:profileId/vacancy-drafts/:draftId')
  @CustomerRoute()
  updateDraft(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('draftId') draftId: string, @Body() body: Body_) {
    return this.requests.updateDraft(me.accountId, profileId, draftId, body ?? {});
  }

  @Delete('me/profiles/:profileId/vacancy-drafts/:draftId')
  @HttpCode(204)
  @CustomerRoute()
  async discardDraft(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('draftId') draftId: string): Promise<void> {
    await this.requests.discardDraft(me.accountId, profileId, draftId);
  }

  @Post('me/profiles/:profileId/vacancy-drafts/:draftId/confirm')
  @CustomerRoute()
  confirmDraft(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Param('draftId') draftId: string, @Body() body: Body_) {
    return this.requests.confirmDraft(me.accountId, me.sessionId, profileId, draftId, body ?? {});
  }

  @Post('me/callback-requests')
  @CustomerRoute()
  async callback(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_, @Res({ passthrough: true }) res: Response) {
    const result = await this.requests.requestCallback(me.accountId, body ?? {});
    res.status(result.created ? 201 : 200);
    return result.body;
  }

  @Get('me/callback-requests')
  @CustomerRoute()
  callbacks(@CurrentCustomer() me: CustomerPrincipal) {
    return this.requests.listCallbacks(me.accountId);
  }

  /** A business's workers it can report on, and its recent "a worker left" reports. */
  @Get('me/profiles/:profileId/workers')
  @CustomerRoute()
  workers(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.workerReports.workers(me.accountId, profileId);
  }

  /** "A worker left": a report and a call from our team, not the claim itself. */
  @Post('me/profiles/:profileId/workers/:placementId/left')
  @CustomerRoute()
  async workerLeft(
    @CurrentCustomer() me: CustomerPrincipal,
    @Param('profileId') profileId: string,
    @Param('placementId') placementId: string,
    @Body() body: Body_,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.workerReports.reportLeft(me.accountId, profileId, placementId, body ?? {});
    res.status(result.created ? 201 : 200);
    return result.body;
  }

  /** A referral partner's leads: first name, kind and stage only. */
  @Get('me/profiles/:profileId/referral-leads')
  @CustomerRoute()
  referralLeads(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.leads.list(me.accountId, profileId);
  }

  /** "Send a lead": someone who wants a job, or a business that needs staff (switched on by CUSTOMER_REFERRAL_LEADS=on). */
  @Post('me/profiles/:profileId/referral-leads')
  @CustomerRoute()
  async sendReferralLead(
    @CurrentCustomer() me: CustomerPrincipal,
    @Param('profileId') profileId: string,
    @Body() body: Body_,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.leads.send(me.accountId, profileId, body ?? {});
    res.status(result.created ? 201 : 200);
    return result.body;
  }

  @Get('me/deletion')
  @CustomerRoute()
  deletionInfo(@CurrentCustomer() me: CustomerPrincipal) {
    return this.requests.deletionInfo(me.accountId);
  }

  @Post('me/deletion/cancel')
  @HttpCode(200)
  @CustomerRoute()
  cancelDeletion(@CurrentCustomer() me: CustomerPrincipal) {
    return this.requests.cancelDeletion(me.accountId);
  }

  /** Delete at once: 200 done, or 202 when it stopped part-way and the team finishes it. */
  @Post('me/deletion/now')
  @HttpCode(200)
  @CustomerRoute()
  async deleteNow(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_, @Res({ passthrough: true }) res: Response) {
    const result = await this.selfDeletion.deleteNow(me.accountId, me.sessionId, body ?? {});
    if (result.status === 'in_progress') res.status(202);
    return result;
  }

  @Post('me/deletion')
  @CustomerRoute()
  requestDeletion(@CurrentCustomer() me: CustomerPrincipal, @Body() body: Body_) {
    return this.requests.requestDeletion(me.accountId, me.sessionId, body ?? {});
  }
}

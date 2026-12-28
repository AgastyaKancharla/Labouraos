import { otpChannel } from '../../common/otp/otp.controller';
import { Body, Controller, Get, Headers, Param, Post, Query, Req, Res, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { PublicPage, publicPageLink, wantsHtml } from '../../common/public-pages';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { InterviewService, publicOwnerResult } from './interview.service';
import { Public } from '../../common/rbac/public.decorator';
import { InterviewStaffResultService, StaffResultBody } from './interview-staff-result.service';

type AuthenticatedRequest = Request & { user: JwtPayload };

@Controller('interviews')
export class InterviewController {
  constructor(
    private readonly interviews: InterviewService,
    private readonly staffResults: InterviewStaffResultService,
  ) {}

  @Get()
  @UseGuards(JwtAuthGuard, RbacGuard)
  @UseInterceptors(PiiMaskingInterceptor)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  list(
    @Req() req: AuthenticatedRequest,
    @Query('vacancyId') vacancyId?: string,
    @Query('agentId') agentId?: string,
    @Query('status') status?: string,
  ) {
    return this.interviews.list(req.user.sub, { vacancyId, agentId, status });
  }

  @Get('vacancies/:vacancyId/slots')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @UseInterceptors(PiiMaskingInterceptor)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  // Scoped like reading the vacancy (RbacGuard): a Team Lead only their own
  // team's vacancies; agents, Managers and the CEO city-wide (role table).
  @RequirePermission('vacancy', 'read', { kind: 'vacancy', from: 'param:vacancyId' })
  slots(@Param('vacancyId') vacancyId: string, @Req() req: AuthenticatedRequest) {
    return this.interviews.listSlots(vacancyId, req.user.sub);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RbacGuard)
  @UseInterceptors(PiiMaskingInterceptor)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  // A Team Lead books only for their own team's job seekers (owner rule, 14 Nov).
  @RequirePermission('job_seeker', 'write', { kind: 'job_seeker', from: 'body:jobSeekerId' })
  book(@Body() body: { vacancyId: string; jobSeekerId: string; slotId?: string; walkInDate?: string; interviewType?: string; onBehalfOfStaffId?: string; acknowledgeNotFieldChecked?: boolean; unpaidBookingReason?: string }, @Req() req: AuthenticatedRequest) {
    // 1 Dec: a walk-in job with no slot is booked for a picked day (walkInDate, YYYY-MM-DD).
    return this.interviews.book({
      vacancyId: body?.vacancyId,
      jobSeekerId: body?.jobSeekerId,
      slotId: typeof body?.slotId === 'string' && body.slotId ? body.slotId : undefined,
      walkInDate: typeof body?.walkInDate === 'string' && body.walkInDate ? body.walkInDate : undefined,
      interviewType: typeof body?.interviewType === 'string' ? body.interviewType : undefined,
      onBehalfOfStaffId: typeof body?.onBehalfOfStaffId === 'string' && body.onBehalfOfStaffId ? body.onBehalfOfStaffId : undefined,
      acknowledgeNotFieldChecked: body?.acknowledgeNotFieldChecked === true,
      unpaidBookingReason: typeof body?.unpaidBookingReason === 'string' ? body.unpaidBookingReason : undefined,
    }, req.user.sub);
  }

  @Get('reply/:token')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async replyPage(
    @Param('token') token: string,
    @Headers('accept') accept: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (wantsHtml(accept)) return this.toPublicPage(res, 'offerReply', token);
    return this.interviews.candidateReplyDetails(token);
  }

  @Post('reply/:token')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  reply(@Param('token') token: string, @Body() body: { answer: 'yes' | 'no' }) {
    return this.interviews.respondFromLink(token, body?.answer);
  }

  @Get('result/:token')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async ownerResultPage(
    @Param('token') token: string,
    @Headers('accept') accept: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (wantsHtml(accept)) return this.toPublicPage(res, 'interviewResult', token);
    return this.interviews.ownerResultDetails(token);
  }

  @Post('result/:token/otp')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  sendOwnerOtp(@Param('token') token: string, @Body('channel') channel?: unknown) {
    // "Send by SMS" (rev 211) after 30 seconds; otherwise WhatsApp first.
    return this.interviews.sendOwnerResultOtp(token, otpChannel(channel));
  }

  @Post('result/:token')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  submitOwnerResult(@Param('token') token: string, @Body() body: {
    otpRequestId: string;
    otpCode: string;
    result: 'selected' | 'not_selected' | 'candidate_no_show';
    resultReason?: string;
    selectedSalaryPaise?: number;
    selectedJoiningDate?: string;
  }) {
    return this.interviews.submitOwnerResult(token, body).then(publicOwnerResult);
  }

  /** Item 30 (3 Dec 2026): the candidate's photo from the owner's interview message (signed, that day only). */
  @Get(':id/candidate-photo')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async candidatePhoto(@Param('id') id: string, @Query('token') token: string | undefined, @Res() res: Response) {
    const url = await this.interviews.candidatePhotoUrl(id, token);
    res.setHeader('Cache-Control', 'private, no-store');
    if (!url) {
      res.status(410).type('html').send('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Photo not available</title></head><body style="font:16px system-ui,sans-serif;padding:24px;color:#0B1E4A"><h1 style="font-size:20px">This photo is no longer available</h1><p>The link works until the end of the interview day. Ask your Laboura agent if you need it again.</p></body></html>');
      return;
    }
    res.redirect(302, url);
  }

  @Get('check/:token')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async checkPage(
    @Param('token') token: string,
    @Headers('accept') accept: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (wantsHtml(accept)) return this.toPublicPage(res, 'offerCheck', token);
    return this.interviews.candidateCheckDetails(token);
  }

  @Post('check/:token')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  check(@Param('token') token: string, @Body() body: { answer: 'yes' | 'no'; shopAnswer?: 'yes' | 'no' }) {
    return this.interviews.submitCandidateOfferCheck(token, body?.answer, body?.shopAnswer);
  }

  /**
   * 25 Nov (rev 211, B6): the candidate's answer to "Was the shop real, at this address, and was
   * the job as described?", recorded by the agent who heard it (his own answered call, or his own
   * WhatsApp conversation with the candidate). "No" pauses the business and tells the Team Lead.
   */
  @Post(':id/shop-check')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  recordShopCheck(
    @Param('id') id: string,
    @Body() body: { answer?: 'yes' | 'no'; channel?: 'call' | 'whatsapp'; callRecordId?: string; note?: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.interviews.recordShopCheckByStaff(id, { id: req.user.sub, role: req.user.role }, body ?? {});
  }

  /**
   * 4 Dec 2026: "Resend the result link to the owner" (FA16, the call agent's profile history,
   * C-Interviews). Scope is checked in InterviewService.resendOwnerResultLink.
   */
  @Post(':id/resend-result-link')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  resendResultLink(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.interviews.resendOwnerResultLink(id, { id: req.user.sub, role: req.user.role });
  }

  /** "Copy link" beside "Resend the result link" (23 Dec 2026): same roles and scope; sends nothing. */
  @Post(':id/resend-result-link/copy')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  copyResultLink(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.interviews.copyOwnerResultLink(id, { id: req.user.sub, role: req.user.role });
  }

  /**
   * 12 Dec 2026 (matchmaker console): sends the owner his code for the result an office agent is about to record.
   * Same flow and the same approved text as the field agent's in-shop code. Scope: InterviewService.assertCanResendResultLink.
   */
  @Post(':id/staff-result/otp')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  sendStaffResultOtp(@Param('id') id: string, @Body() body: StaffResultBody, @Req() req: AuthenticatedRequest) {
    return this.staffResults.sendOtp(id, { id: req.user.sub, role: req.user.role }, body ?? {});
  }

  /**
   * 12 Dec 2026 (matchmaker console): an office agent records the owner's result. Mode A: the owner's code. Mode B: no code,
   * only on the agent's own answered call to the business after the slot ended, with a note. The answer carries no money.
   */
  @Post(':id/staff-result')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  recordStaffResult(@Param('id') id: string, @Body() body: StaffResultBody, @Req() req: AuthenticatedRequest) {
    return this.staffResults.record(id, { id: req.user.sub, role: req.user.role }, body ?? {});
  }

  @Post(':id/call-reply')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  recordCallReply(
    @Param('id') id: string,
    @Body() body: { callRecordId: string; answer: 'accepted_offer' | 'rejected_offer'; reason?: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.interviews.respondFromCall(id, body.callRecordId, body.answer, body.reason, req.user.sub);
  }

  /** Links already sent by SMS and WhatsApp open the new phone pages (/p/...). */
  private toPublicPage(res: Response, page: PublicPage, token: string): void {
    res.redirect(302, publicPageLink(page, token));
  }
}

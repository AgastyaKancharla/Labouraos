import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { queryText } from '../../common/http/plain-query';
import { WhatsAppInboxService } from './whatsapp-inbox.service';
import { WhatsAppMediaSendService } from './whatsapp-media-send.service';

type AuthRequest = Request & { user: JwtPayload };
const actorOf = (req: AuthRequest) => ({ id: req.user.sub, role: req.user.role });

/**
 * The WhatsApp tab (call agent console) and the Team Lead's WhatsApp widget
 * (rev 202). A call agent sees and answers only the conversations assigned to
 * him; a Team Lead or Manager sees their team's and the unassigned ones; the
 * CEO sees all. Phone numbers are masked to the last 4 digits for everyone but
 * the CEO (PiiMaskingInterceptor).
 */
@Controller('whatsapp')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class WhatsAppInboxController {
  constructor(
    private readonly inbox: WhatsAppInboxService,
    /** 18 Dec 2026: photos, voice notes and files agents send (retry and open go through it; the rest as before). */
    private readonly mediaSend: WhatsAppMediaSendService,
  ) {}

  @Get('conversations')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  list(
    @Req() req: AuthRequest,
    @Query('status') status?: string,
    @Query('filter') filter?: string,
    @Query('q') q?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('label') label?: string,
  ) {
    return this.inbox.list(actorOf(req), queryText(status, 'status'), {
      filter: queryText(filter, 'filter'),
      q: queryText(q, 'q'),
      cursor: queryText(cursor, 'cursor'),
      limit: queryText(limit, 'limit'),
      label: queryText(label, 'label'),
    });
  }

  /** Inbox v2: unread chats and messages for the menu badge (a call agent's own; a senior's scope). */
  @Get('unread')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  unread(@Req() req: AuthRequest) {
    return this.inbox.unread(actorOf(req));
  }

  @Get('overview')
  @RequireRoles('team_lead', 'manager', 'ceo')
  overview(@Req() req: AuthRequest) {
    return this.inbox.overview(actorOf(req));
  }

  @Get('conversations/:id')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  thread(@Req() req: AuthRequest, @Param('id') id: string, @Query('before') before?: string, @Query('limit') limit?: string, @Query('around') around?: string) {
    return this.inbox.thread(actorOf(req), id, { before: queryText(before, 'before'), limit: queryText(limit, 'limit'), around: queryText(around, 'around') });
  }

  /** 18 Dec 2026: search inside this chat (text and captions, newest first, at most 50). Same people as opening it. */
  @Get('conversations/:id/search')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  search(@Req() req: AuthRequest, @Param('id') id: string, @Query('q') q?: string) {
    return this.inbox.searchMessages(actorOf(req), id, queryText(q, 'q'));
  }

  /** Inbox v2: the assigned agent or a senior opened the chat: its unread number goes. */
  @Post('conversations/:id/read')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  read(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inbox.markRead(actorOf(req), id);
  }

  /** Inbox v2: "typing…" to the person, the assigned agent only. */
  @Post('conversations/:id/typing')
  @HttpCode(200)
  @RequireRoles('call_agent')
  typing(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inbox.typing(actorOf(req), id);
  }

  /** Inbox v2: send a failed text again (inside the 24-hour window). */
  @Post('messages/:id/retry')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  retry(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.mediaSend.retry(actorOf(req), id);
  }

  /**
   * Item 37 (3 Dec 2026): play or view an incoming voice note, photo, video or document. Same people
   * as opening the conversation. Audio, pictures, video and PDF open in place; anything else downloads.
   */
  @Get('messages/:id/media')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  async media(@Req() req: AuthRequest, @Param('id') id: string, @Res() res: Response) {
    const file = await this.mediaSend.open(actorOf(req), id);
    const type = file.contentType.split(';')[0]!.trim().toLowerCase();
    const inline = /^(audio|image|video)\/[a-z0-9.+-]+$/.test(type) && type !== 'image/svg+xml' || type === 'application/pdf';
    res.setHeader('Content-Type', inline ? type : 'application/octet-stream');
    res.setHeader('Content-Disposition', inline ? 'inline' : 'attachment; filename="whatsapp-file"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(file.data);
  }

  @Post('conversations/:id/reply')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  reply(@Req() req: AuthRequest, @Param('id') id: string, @Body('text') text: unknown, @Body('replyToMessageId') replyToMessageId: unknown) {
    return this.inbox.reply(actorOf(req), id, text, replyToMessageId);
  }

  @Post('conversations/:id/template')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  template(@Req() req: AuthRequest, @Param('id') id: string, @Body('template') template: unknown) {
    return this.inbox.sendTemplate(actorOf(req), id, template);
  }

  /** Start a WhatsApp chat with someone in our records who has not written to us (owner, 19 Dec 2026). */
  @Post('start')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  start(@Req() req: AuthRequest, @Body('subjectType') subjectType: unknown, @Body('subjectId') subjectId: unknown, @Body('extraNumberId') extraNumberId?: unknown) {
    return this.inbox.startChat(actorOf(req), subjectType, subjectId, extraNumberId);
  }

  @Post('conversations/:id/send-link')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  sendLink(@Req() req: AuthRequest, @Param('id') id: string, @Body('kind') kind: unknown) {
    return this.inbox.sendLink(actorOf(req), id, kind);
  }

  @Post('conversations/:id/outcome')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  close(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: { outcome?: unknown; note?: unknown; reasons?: unknown; reason?: unknown; followUpAt?: unknown; month?: unknown }) {
    return this.inbox.close(actorOf(req), id, body?.outcome, body?.note, { reasons: body?.reasons, reason: body?.reason, followUpAt: body?.followUpAt, month: body?.month });
  }

  /** "We contacted them": reached by a call or in person, so the chat no longer waits. Nothing is sent. */
  @Post('conversations/:id/contacted')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  contacted(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inbox.contacted(actorOf(req), id);
  }

  @Post('conversations/:id/link')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  link(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: { code?: unknown; reason?: unknown }) {
    return this.inbox.link(actorOf(req), id, body?.code, body?.reason);
  }

  /** Call a new person from the conversation (the number never reaches the screen). */
  @Post('conversations/:id/call')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  call(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inbox.callConversation(actorOf(req), id);
  }

  /** Register a new person: name, heard from WhatsApp and a prefill reference for the number. */
  @Post('conversations/:id/registration-prefill')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  registrationPrefill(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inbox.registrationPrefill(actorOf(req), id);
  }

  @Post('conversations/:id/take')
  @HttpCode(200)
  @RequireRoles('call_agent')
  take(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inbox.take(actorOf(req), id);
  }

  @Post('conversations/:id/assign')
  @HttpCode(200)
  @RequireRoles('team_lead', 'manager', 'ceo')
  assign(@Req() req: AuthRequest, @Param('id') id: string, @Body('staffId') staffId: unknown) {
    return this.inbox.reassign(actorOf(req), id, staffId);
  }

  // ---- "Send on WhatsApp" next to Resend: WhatsApp first, SMS as fallback (same rights as Resend; agents only, rev 211) ----

  @Post('send-link/registration/:jobSeekerId')
  @HttpCode(200)
  @RequireRoles('call_agent', 'field_agent')
  @RequirePermission('job_seeker', 'write', { kind: 'job_seeker', from: 'param:jobSeekerId' })
  async registrationLink(@Req() req: AuthRequest, @Param('jobSeekerId') jobSeekerId: string) {
    return { sentBy: await this.inbox.sendLinkFor('registration', jobSeekerId, req.user.sub) };
  }

  @Post('send-link/agreement/:businessId')
  @HttpCode(200)
  @RequireRoles('call_agent', 'field_agent')
  @RequirePermission('business', 'write', { kind: 'business', from: 'param:businessId' })
  async agreementLink(@Req() req: AuthRequest, @Param('businessId') businessId: string) {
    return { sentBy: await this.inbox.sendLinkFor('agreement', businessId, req.user.sub) };
  }

  @Post('send-link/referral-terms/:referralId')
  @HttpCode(200)
  @RequireRoles('call_agent', 'field_agent')
  @RequirePermission('referral', 'write', { kind: 'referral', from: 'param:referralId' })
  async referralTermsLink(@Req() req: AuthRequest, @Param('referralId') referralId: string) {
    return { sentBy: await this.inbox.sendLinkFor('referral_terms', referralId, req.user.sub) };
  }
}

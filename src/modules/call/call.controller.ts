import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { CallService } from './call.service';
import { CallAccessGuard, CallPlaceGuard } from './call-access.guard';
import { Public } from '../../common/rbac/public.decorator';

type AuthenticatedRequest = Request & { user: JwtPayload; rawBody?: Buffer };

@Controller()
export class CallController {
  constructor(private readonly calls: CallService) {}

  @Post('telephony/webhook/call-status')
  @Public('webhook: the sender is checked by its signature, not a staff login')
  applyStatus(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-telephony-signature') sig1?: string,
    @Headers('x-signature') sig2?: string,
  ) {
    const signature = sig1 || sig2;
    return this.calls.applyWebhook(req.rawBody, signature);
  }

  /** TeleCMI call reports (no signature from TeleCMI: the URL carries our key, TELECMI_WEBHOOK_KEY). */
  @Post('telephony/webhook/telecmi')
  @Public('webhook: TeleCMI signs nothing, so the sender is checked by the secret key in the URL and the app id')
  applyTeleCmi(@Query('key') key: string | undefined, @Body() body: Record<string, unknown>) {
    return this.calls.applyTeleCmiReport(key, body);
  }

  /** What TeleCMI's live events looked like (no numbers, no payloads), to check on the live system what arrives. CEO only. */
  @Get('telephony/live-event-shapes')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('ceo')
  @Header('Cache-Control', 'no-store')
  liveEventShapes() {
    return this.calls.liveEventShapes();
  }

  /** The browser phone's own sign-in (office staff only, only their own TeleCMI user, never cached). */
  @Get('telephony/browser-phone')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  @Header('Cache-Control', 'no-store')
  browserPhone(@Req() req: AuthenticatedRequest) {
    return this.calls.browserPhoneLogin({ id: req.user.sub, role: req.user.role });
  }

  /** The agent's own TeleCMI status (online / break / offline), set by his console so company-number calls ring him (17 Dec 2026). */
  @Post('telephony/browser-phone/status')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  browserPhoneStatus(@Req() req: AuthenticatedRequest, @Body() body: { status?: unknown }) {
    return this.calls.browserPhoneStatus({ id: req.user.sub, role: req.user.role }, body?.status);
  }

  /** 28 Dec 2026: from his own live call, call a second person (the first waits on hold). */
  @Post('telephony/browser-phone/transfer')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  transferCall(@Req() req: AuthenticatedRequest, @Body() body: { callId?: unknown; to?: unknown }) {
    return this.calls.transferCall({ id: req.user.sub, role: req.user.role }, body);
  }

  /** Join all three (`merge`), or go back to the first person (`cancel`). */
  @Post('telephony/browser-phone/transfer/control')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  transferControl(@Req() req: AuthenticatedRequest, @Body() body: { callId?: unknown; action?: unknown }) {
    return this.calls.transferControl({ id: req.user.sub, role: req.user.role }, body);
  }

  @Get('calls/:id/recording')
  @UseGuards(JwtAuthGuard, RbacGuard, CallAccessGuard)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo', 'quality_auditor')
  recording(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.calls.recordingLink({ id: req.user.sub, role: req.user.role }, id);
  }

  @Get('calls/:id')
  @UseGuards(JwtAuthGuard, RbacGuard, CallAccessGuard)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  getOne(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.calls.getOne({ id: req.user.sub, role: req.user.role }, id);
  }

  @Get('calls')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  list(
    @Req() req: AuthenticatedRequest,
    @Query('subjectType') subjectType?: string,
    @Query('subjectId') subjectId?: string,
  ) {
    if (!subjectType || !subjectId) {
      throw new BadRequestException('subjectType and subjectId are required');
    }
    return this.calls.list({ id: req.user.sub, role: req.user.role }, subjectType, subjectId);
  }

  @Post('calls')
  @UseGuards(JwtAuthGuard, RbacGuard, CallPlaceGuard)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  place(
    @Body()
    body: {
      subjectType?: string;
      subjectId?: string;
      purpose?: string;
      relatedType?: string;
      relatedId?: string;
      extraNumberId?: string;
    },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.calls.place({ id: req.user.sub, role: req.user.role }, body);
  }

  @Post('calls/:id/outcome')
  @UseGuards(JwtAuthGuard, RbacGuard, CallAccessGuard)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  outcome(
    @Param('id') id: string,
    @Body() body: { agentOutcome?: string; reason?: string; callbackAt?: string; outcome?: string; reasons?: string[]; note?: string; followUpAt?: string; month?: string; days?: number },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.calls.recordOutcome({ id: req.user.sub, role: req.user.role }, id, body);
  }

  /** 10 Dec 2026: link a call to an unknown number to the person the agent registered from it (own call, 2 hours). */
  @Post('calls/:id/subject')
  @UseGuards(JwtAuthGuard, RbacGuard, CallAccessGuard)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  linkSubject(@Param('id') id: string, @Body() body: { subjectType?: string; subjectId?: string; otherNumber?: boolean }, @Req() req: AuthenticatedRequest) {
    return this.calls.linkSubject({ id: req.user.sub, role: req.user.role }, id, body ?? {});
  }

  /** Test mode only (call-test-mode.ts): pretend the phone system answered, didn't, or ended the caller's own call. */
  @Post('calls/:id/test-mode')
  @UseGuards(JwtAuthGuard, RbacGuard, CallAccessGuard)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  simulateForTest(@Param('id') id: string, @Body() body: { outcome?: string }, @Req() req: AuthenticatedRequest) {
    return this.calls.simulateForTest({ id: req.user.sub, role: req.user.role }, id, body?.outcome);
  }

  /** 21 Nov fixes: a Team Lead (own team's), Manager or the CEO lifts a wrong number / do not call, with a reason. */
  @Post('contact-blocks/lift')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('team_lead', 'manager', 'ceo')
  liftBlock(
    @Body() body: { subjectType?: string; subjectId?: string; kind?: string; reason?: string },
    @Req() req: AuthenticatedRequest,
  ) {
    if (typeof body?.subjectType !== 'string' || typeof body?.subjectId !== 'string' || typeof body?.kind !== 'string') {
      throw new BadRequestException('subjectType, subjectId and kind are required');
    }
    return this.calls.liftContactBlock({ id: req.user.sub, role: req.user.role }, body.subjectType, body.subjectId, body.kind, body.reason);
  }

  @Patch('calls/:id')
  @UseGuards(JwtAuthGuard, RbacGuard, CallAccessGuard)
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  updateNotes(
    @Param('id') id: string,
    @Body() body: { notes?: string; agentOutcomeReason?: string; reason?: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.calls.updateNotes(
      { id: req.user.sub, role: req.user.role, teamLeadId: req.user.teamLeadId },
      id,
      body,
    );
  }
}

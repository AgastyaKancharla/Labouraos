import { Body, Controller, Get, Headers, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { AuditService } from '../../common/audit/audit.service';
import { codedError } from '../../common/http/coded-error';
import { otpChannel } from '../../common/otp/otp.controller';
import { pageContextFrom } from '../../common/page-gate/page-gate.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { Public } from '../../common/rbac/public.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { withoutLinkToken } from '../../common/public-link-response';
import { ConsentLinkService } from '../consent/consent-link.service';
import { linkChannel } from '../message/link-channel';
import { BusinessJourneyService } from './business-journey.service';
import { JOURNEY_PROOF_HEADER } from './journey-proof';

const PUBLIC_REASON = 'token page: the business owner proves who he is with the agreement link token';

/**
 * One-link business onboarding (16 Dec 2026): the owner's page on his agreement link. Every route is opened by
 * the link's own token, like the agreement page; the vacancy confirmation also needs his number proved for
 * this session (a number proof, or the code that signed or a fresh one).
 */
@Controller('consent')
export class BusinessJourneyPublicController {
  constructor(private readonly journey: BusinessJourneyService) {}

  @Get(':token/journey')
  @Public(PUBLIC_REASON)
  state(@Param('token') token: string, @Headers(JOURNEY_PROOF_HEADER) proof: string | undefined, @Req() req: Request) {
    return this.journey.stateForLink(token, pageContextFrom(req), proof);
  }

  @Get(':token/journey/vacancies')
  @Public(PUBLIC_REASON)
  vacancies(@Param('token') token: string, @Req() req: Request) {
    return this.journey.vacanciesForLink(token, pageContextFrom(req));
  }

  @Post(':token/journey/send-otp')
  @Public(PUBLIC_REASON)
  sendOtp(@Param('token') token: string, @Body('channel') channel?: unknown) {
    return this.journey.sendProofCode(token, otpChannel(channel));
  }

  @Post(':token/journey/proof')
  @Public(PUBLIC_REASON)
  prove(@Param('token') token: string, @Body() body: { otpRequestId?: unknown; code?: unknown }) {
    return this.journey.proveWithCode(token, body?.otpRequestId, body?.code);
  }

  @Post(':token/journey/vacancies/confirm')
  @Public(PUBLIC_REASON)
  confirm(
    @Param('token') token: string,
    @Body() body: { vacancies?: unknown; acceptBelowMinimum?: unknown },
    @Headers(JOURNEY_PROOF_HEADER) proof: string | undefined,
    @Req() req: Request,
  ) {
    return this.journey.confirmVacancies(token, body ?? {}, pageContextFrom(req), proof);
  }

  @Post(':token/journey/payment')
  @Public(PUBLIC_REASON)
  payment(@Param('token') token: string) {
    return this.journey.paymentForLink(token);
  }

  /** Owner, 19 Dec 2026: kept for pages still open; the plan is the agent's, so only the plan already set is accepted (else 409). */
  @Post(':token/journey/first-hire-plan')
  @Public(PUBLIC_REASON)
  choosePlan(@Param('token') token: string, @Body('plan') plan: unknown) {
    return this.journey.choosePlanForLink(token, plan);
  }
}

type Authed = Request & { user: JwtPayload };

/**
 * Staff side: where the owner is on his one link, and one "Resend link" for the whole journey. Call agents and the
 * seniors (Team Lead, Manager, CEO) use it on the business page; Laboura Field has its own route for its agents.
 */
@Controller('businesses')
@UseGuards(JwtAuthGuard, RbacGuard)
export class BusinessJourneyStaffController {
  constructor(
    private readonly journey: BusinessJourneyService,
    private readonly consentLinks: ConsentLinkService,
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
  ) {}

  @Get(':id/journey')
  @RequireRoles('field_agent', 'call_agent', 'team_lead', 'manager', 'ceo')
  @RequirePermission('business', 'read')
  view(@Param('id') id: string) {
    return this.journey.agentView(id);
  }

  @Post(':id/journey/resend')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  @RequirePermission('business', 'read')
  async resend(@Param('id') id: string, @Body() body: { channel?: unknown }, @Req() req: Authed) {
    const view = await this.journey.agentView(id);
    if (!view.canResend) {
      throw codedError(HttpStatus.CONFLICT, 'JOURNEY_ALREADY_DONE', 'The owner has finished every step. Nothing to send.');
    }
    // The same link, message and template as the first send: it opens the page at the step the owner is on.
    // Owner, 20 Dec 2026: a resend keeps the kind of link the owner has: onboarding only (sent from the office, the
    // payment link goes separately) or with the ₹499 inside (a field agent's).
    const onboardingOnly = await this.consentLinks.latestAgreementLinkIsOnboardingOnly(id);
    const { linkId: _linkId, ...issued } = await this.consentLinks.createAgreementLink(id, req.user.sub, undefined, { channel: linkChannel(body?.channel), sentByStaffId: req.user.sub, onboardingOnly });
    void _linkId;
    const business = await this.prisma.business.findUnique({ where: { id }, select: { code: true, city: true } });
    await this.audit.log({
      actorId: req.user.sub, action: 'business.journey_link_resent', entityType: 'business', entityCode: business?.code ?? id,
      after: { step: view.current, sentBy: issued.sentBy ?? null }, changedFields: ['agreementLink'],
      reason: `One link sent again (owner is on: ${view.stepLabel})`, city: business?.city,
    });
    return { ...withoutLinkToken(issued), step: view.current, stepLabel: view.stepLabel };
  }

  /**
   * "Copy link" beside "Resend link" (23 Dec 2026): the owner's one link of the same kind as his latest, sent to nobody, to paste
   * in his chat. Same roles, same permission and same "nothing left to send" refusal as the resend; audited.
   */
  @Post(':id/journey/copy')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  @RequirePermission('business', 'read')
  async copy(@Param('id') id: string, @Req() req: Authed) {
    const view = await this.journey.agentView(id);
    if (!view.canResend) {
      throw codedError(HttpStatus.CONFLICT, 'JOURNEY_ALREADY_DONE', 'The owner has finished every step. Nothing to send.');
    }
    return { ...(await this.consentLinks.copyableAgreementLink(id, { id: req.user.sub, role: req.user.role })), step: view.current, stepLabel: view.stepLabel };
  }
}

import { LINK_SENDING_ROLES, linkChannel } from '../message/link-channel';
import { MessagingService } from '../message/messaging.service';
import { RegisterForAgentService } from '../register-for-agent/register-for-agent.service';
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Request } from 'express';
import { ReferralService } from './referral.service';
import { ConsentLinkService } from '../consent/consent-link.service';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { withoutPaymentAmounts } from '../../common/rbac/money-visibility';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { CreateReferralDto } from './dto/create-referral.dto';
import { withoutLinkToken } from '../../common/public-link-response';

@Controller('referrals')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class ReferralController {
  constructor(
    private readonly referralService: ReferralService,
    private readonly consentLinkService: ConsentLinkService,
    private readonly messaging: MessagingService,
    private readonly registerFor: RegisterForAgentService,
  ) {}

  @Post(':id/terms-links')
  // Owner, 21 Dec 2026: every agent and senior may press send buttons (HR and Finance never).
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('referral', 'write')
  async createTermsLink(
    @Param('id') referralId: string,
    @Body() body: { language?: string; channel?: string },
    @Req() req: Request & { user: JwtPayload },
  ) {
    // AC-3: the link goes to the partner (WhatsApp first, SMS as backup; or "Send by SMS"); staff never get its token.
    return withoutLinkToken(await this.consentLinkService.createReferralTermsLink(
      referralId,
      req.user.sub,
      body?.language,
      { channel: linkChannel(body?.channel), sentByStaffId: req.user.sub },
    ));
  }

  /** "Copy link" beside "Send terms link" (23 Dec 2026): same roles and permission; sends nothing. */
  @Post(':id/terms-links/copy')
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('referral', 'write')
  copyTermsLink(@Param('id') referralId: string, @Req() req: Request & { user: JwtPayload }) {
    return this.consentLinkService.copyableReferralTermsLink(referralId, { id: req.user.sub, role: req.user.role });
  }

  @Post()
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead')
  @RequirePermission('referral', 'write')
  async create(
    @Body() body: CreateReferralDto,
    @Req() req: Request & { user: JwtPayload },
  ) {
    // Owner, 21 Dec 2026: a senior must pick the agent (forStaffId); the agent is the registrar.
    const owner = await this.registerFor.resolve(req.user, 'referral', body);
    const referral = await this.referralService.create(body, req.user.sub, { registeredForStaffId: owner.forStaffId });
    await this.registerFor.afterSaved(req.user, 'referral', referral, owner);
    const registration = await this.consentLinkService.createReferralTermsLink(
      referral.id,
      req.user.sub,
      body.language,
    );
    // Guide, referral partners: on saving, the partner gets the RF- ID. The registration link message
    // carries it (referral_terms_link), so only that one goes (launch list item 26, 3 Dec 2026: the
    // partner used to get the ID twice a second apart). If the link could not be sent, the ID still
    // goes on its own, WhatsApp first, SMS as backup (rev 211).
    const idSms = registration.sentBy
      ? true
      : await this.messaging
          .sendPreferWhatsApp({ template: 'referral_partner_id', subjectType: 'referral', subjectId: referral.id, variables: { code: referral.code, name: referral.name } })
          .then((row) => row.status !== 'failed')
          .catch(() => false);
    return {
      ...referral,
      idSmsSent: idSms,
      registrationLinkSent: registration.success,
      registrationLinkExpiresAt: registration.expiresAt,
    };
  }

  @Get()
  @RequireRoles('call_agent', 'manager', 'ceo', 'finance', 'field_agent', 'team_lead')
  @RequirePermission('referral', 'read')
  async findAll(@Req() req: Request & { user: JwtPayload }) {
    return this.referralService.findAll({ id: req.user.sub, role: req.user.role });
  }

  @Get(':id')
  @RequireRoles('call_agent', 'manager', 'ceo', 'finance', 'field_agent', 'team_lead')
  @RequirePermission('referral', 'read')
  async findById(@Param('id') id: string, @Req() req: Request & { user: JwtPayload }) {
    // Payments column (AGENTS.md §7): only the CEO and Finance read payout amounts.
    return withoutPaymentAmounts(await this.referralService.findById(id, { id: req.user.sub, role: req.user.role }), req.user.role);
  }

  @Patch(':id')
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead')
  @RequirePermission('referral', 'write')
  async update(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.referralService.update(id, body, {
      id: req.user.sub,
      role: req.user.role,
      teamLeadId: req.user.teamLeadId,
    });
  }

  /** Pause a partner: CEO only, reason required, audited (guide, Referral partners). */
  @Post(':id/pause')
  @RequireRoles('ceo')
  @RequirePermission('referral', 'write')
  async pause(@Param('id') id: string, @Body('reason') reason: unknown, @Req() req: Request & { user: JwtPayload }) {
    return this.referralService.pause(id, req.user.sub, reason);
  }

  /** Unpause: the partner takes new referrals again. CEO only, audited. */
  @Post(':id/unpause')
  @RequireRoles('ceo')
  @RequirePermission('referral', 'write')
  async unpause(@Param('id') id: string, @Body('reason') reason: unknown, @Req() req: Request & { user: JwtPayload }) {
    return this.referralService.unpause(id, req.user.sub, reason);
  }
}

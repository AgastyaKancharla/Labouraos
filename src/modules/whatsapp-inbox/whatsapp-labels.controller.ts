import { Body, Controller, HttpCode, Param, Post, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { WhatsAppInboxService } from './whatsapp-inbox.service';

type AuthRequest = Request & { user: JwtPayload };

/**
 * Chat labels Paid / Vacancy / Future (owner, 18 Dec 2026). Whoever may act on the chat puts a label on or
 * takes it off: its assigned call agent, or a Team Lead / Manager whose tree it is in (or unassigned), or the
 * CEO (WhatsAppInboxService.setLabel, the same load + act rules as a reply). Audited; a live update follows.
 */
@Controller('whatsapp')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class WhatsAppLabelsController {
  constructor(private readonly inbox: WhatsAppInboxService) {}

  @Post('conversations/:id/labels')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  setLabel(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: { label?: unknown; on?: unknown }) {
    return this.inbox.setLabel({ id: req.user.sub, role: req.user.role }, id, body?.label, body?.on);
  }
}

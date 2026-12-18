import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { WhatsAppQuickRepliesService } from './whatsapp-quick-replies.service';

type AuthRequest = Request & { user: JwtPayload };
const actorOf = (req: AuthRequest) => ({ id: req.user.sub, role: req.user.role });

/**
 * Quick replies (owner, 18 Dec 2026): everyone who answers in the WhatsApp inbox (call agent, Team Lead,
 * Manager, CEO) reads the switched-on ones for the composer. Only the CEO and the Manager add, edit,
 * reorder and switch them off; every other role is 403 (RbacGuard).
 */
@Controller('whatsapp/quick-replies')
@UseGuards(JwtAuthGuard, RbacGuard)
export class WhatsAppQuickRepliesController {
  constructor(private readonly quickReplies: WhatsAppQuickRepliesService) {}

  @Get()
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  active() {
    return this.quickReplies.active();
  }

  /** The management screen: switched-off ones too. */
  @Get('all')
  @RequireRoles('manager', 'ceo')
  all() {
    return this.quickReplies.all();
  }

  @Post()
  @HttpCode(201)
  @RequireRoles('manager', 'ceo')
  create(@Req() req: AuthRequest, @Body() body: Record<string, unknown>) {
    return this.quickReplies.create(actorOf(req), body);
  }

  @Post('order')
  @HttpCode(200)
  @RequireRoles('manager', 'ceo')
  reorder(@Req() req: AuthRequest, @Body('ids') ids: unknown) {
    return this.quickReplies.reorder(actorOf(req), ids);
  }

  @Patch(':id')
  @RequireRoles('manager', 'ceo')
  update(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.quickReplies.update(actorOf(req), id, body);
  }
}

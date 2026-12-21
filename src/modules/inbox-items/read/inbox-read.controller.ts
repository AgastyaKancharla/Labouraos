import { Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../../common/auth/jwt-payload.interface';
import { queryText } from '../../../common/http/plain-query';
import { PiiMaskingInterceptor } from '../../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { SIGNED_IN_STAFF_ROLES } from '../../../common/rbac/rbac.types';
import { RequireRoles } from '../../../common/rbac/roles.decorator';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../../common/runtime-switch/runtime-switch.service';
import { InboxListService } from './inbox-list.service';
import { InboxPresenceService } from './inbox-presence.service';
import { INBOX_ROLES, InboxScopeService } from './inbox-scope.service';
import { InboxTakeService } from './inbox-take.service';
import { InboxTimelineService } from './inbox-timeline.service';

type AuthRequest = Request & { user: JwtPayload };
const actorOf = (req: AuthRequest) => ({ id: req.user.sub, role: req.user.role });

/**
 * The agent Inbox (owner plan, 21 Dec 2026), read side. Everything but /inbox/config is refused (403 INBOX_OFF) while the
 * `inbox_screen` switch is not on for the person. Phone numbers are masked like everywhere else (PiiMaskingInterceptor).
 */
@Controller('inbox')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class InboxReadController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly switches: RuntimeSwitchService,
    private readonly scope: InboxScopeService,
    private readonly list: InboxListService,
    private readonly timeline: InboxTimelineService,
    private readonly take: InboxTakeService,
    private readonly presence: InboxPresenceService,
  ) {}

  /** Any signed-in staff: is the screen on for me, and is the items table being filled (off / shadow). */
  @Get('config')
  @RequireRoles(...SIGNED_IN_STAFF_ROLES)
  async config(@Req() req: AuthRequest) {
    const staff = await this.prisma.staff.findUnique({ where: { id: req.user.sub }, select: { code: true, role: true } });
    const usable = !!staff && (INBOX_ROLES as readonly string[]).includes(staff.role);
    return {
      screen: usable ? await this.switches.inboxScreenFor(staff.code) : false,
      items: await this.switches.value('inbox_items'),
    };
  }

  @Get('my')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  async my(@Req() req: AuthRequest, @Query('tab') tab?: string, @Query('cursor') cursor?: string, @Query('staffId') staffId?: string) {
    await this.scope.assertScreenOn(actorOf(req));
    return this.list.list(actorOf(req), queryText(tab, 'tab'), queryText(cursor, 'cursor'), queryText(staffId, 'staffId'));
  }

  @Get('items/:id')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  async item(@Req() req: AuthRequest, @Param('id') id: string, @Query('before') before?: string) {
    await this.scope.assertScreenOn(actorOf(req));
    return this.timeline.open(actorOf(req), id, queryText(before, 'before'));
  }

  @Post('items/:id/take')
  @HttpCode(200)
  @RequireRoles('call_agent')
  async takeItem(@Req() req: AuthRequest, @Param('id') id: string) {
    await this.scope.assertScreenOn(actorOf(req));
    return this.take.take(actorOf(req), id);
  }

  /** "I am looking at this": a soft marker for 90 seconds, never ownership. Answers who else is looking. */
  @Post('items/:id/presence')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  async lookAt(@Req() req: AuthRequest, @Param('id') id: string) {
    const actor = actorOf(req);
    await this.scope.assertScreenOn(actor);
    const item = await this.scope.loadVisible(actor, id);
    const me = await this.prisma.staff.findUnique({ where: { id: actor.id }, select: { name: true } });
    return { others: this.presence.touch(item.id, { staffId: actor.id, name: me?.name ?? '' }) };
  }
}

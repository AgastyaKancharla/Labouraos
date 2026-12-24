import { Body, Controller, Get, Param, Post, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { linkChannel } from '../message/link-channel';
import { FirstHireService } from './first-hire.service';

type Req_ = Request & { user: JwtPayload };

/**
 * A Manager sees no money and no pricing (AGENTS.md §7; owner decision 4 Dec 2026: no fee
 * percentages for a Manager, as no rupees). The interceptor strips the *Paise fields; this also
 * drops the fee and GST percentages and the UPI link and QR, which carry the amount inside them.
 */
export function firstHireForManager<T extends object>(status: T): T {
  const without = (value: unknown, keys: string[]) => {
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
  };
  const rest = without(status, ['laterHireFeePercent', 'gstPercent']) as Record<string, unknown>;
  const first = rest.firstPlacement as Record<string, unknown> | null | undefined;
  return {
    ...rest,
    payment: without(rest.payment, ['upiUri', 'qrSvg']),
    firstPlacement: first ? { ...first, upgradePayment: without(first.upgradePayment, ['upiUri', 'qrSvg']) } : (first ?? null),
  } as unknown as T;
}

/**
 * A business's first hire (owner, 1 Dec 2026): ₹499 by default, or 15% with the guarantee; every
 * later hire 15%. The record is the business (or its first placement), scoped by RbacGuard from
 * the route's id like every other business and placement route.
 */
@Controller()
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class FirstHireController {
  constructor(private readonly firstHire: FirstHireService) {}

  @Get('businesses/:id/first-hire')
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo', 'finance')
  @RequirePermission('business', 'read')
  async status(@Param('id') id: string, @Req() req: Req_) {
    const status = await this.firstHire.status(id);
    return req.user.role === 'manager' ? firstHireForManager(status) : status;
  }

  @Post('businesses/:id/first-hire/plan')
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  // A pricing choice: the business write rule (account agent, his team, management; a call agent only on
  // his own lead), unlike the ₹499 link which any call agent may send.
  @RequirePermission('business', 'write')
  async choosePlan(@Param('id') id: string, @Body() body: { plan?: unknown }, @Req() req: Req_) {
    const status = await this.firstHire.choosePlan(id, body?.plan, { id: req.user.sub, role: req.user.role });
    // 5 Dec (PR 273 review): the answer is the full status, so a Manager gets the same redaction as GET.
    return req.user.role === 'manager' ? firstHireForManager(status) : status;
  }

  /**
   * The ₹499 request to the owner (WhatsApp first, SMS as backup), and its QR for the agent's phone.
   * Managers cannot reach this, paid-outside or guarantee-upgrade (roles below), so only GET and
   * the plan choice above need the Manager redaction. Team Leads may send it for their team's businesses (RbacGuard scope).
   */
  @Post('businesses/:id/first-hire/payment-request')
  // Owner decision 21 Dec 2026: Team Leads may send this (and see the per-person amount); Managers, HR and Finance never reach it.
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'ceo')
  // Read scope: a call agent sends it for any business by phone; the service keeps field agents to their own accounts.
  @RequirePermission('business', 'read')
  requestPayment(@Param('id') id: string, @Body() body: { channel?: unknown }, @Req() req: Req_) {
    return this.firstHire.requestPayment(id, { id: req.user.sub, role: req.user.role }, linkChannel(body?.channel));
  }

  /** "Copy link" beside the ₹499 send button (23 Dec 2026): same roles and checks as sending; sends nothing. */
  @Post('businesses/:id/first-hire/payment-request/copy')
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'ceo')
  @RequirePermission('business', 'read')
  copyPaymentRequest(@Param('id') id: string, @Req() req: Req_) {
    return this.firstHire.copyPaymentLink(id, { id: req.user.sub, role: req.user.role });
  }

  /** Finance or the CEO: the ₹499 was paid before the software asked (owner decision, 1 Dec). */
  @Post('businesses/:id/first-hire/paid-outside')
  @RequireRoles('finance', 'ceo')
  @RequirePermission('business', 'read')
  recordPaidOutside(@Param('id') id: string, @Body() body: { note?: unknown; method?: unknown }, @Req() req: Req_) {
    return this.firstHire.recordPaidOutside(id, body, { id: req.user.sub, role: req.user.role });
  }

  /** A ₹499 first hire takes the guarantee (15% + GST less the ₹499) while the worker is still in the job. */
  @Post('placements/:id/guarantee-upgrade')
  // Owner decision 21 Dec 2026: Team Leads may send this (and see the per-person amount); Managers, HR and Finance never reach it.
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'ceo')
  // Read scope; the service keeps field agents to their own accounts (as the ₹499 request).
  @RequirePermission('placement', 'read')
  requestUpgrade(@Param('id') id: string, @Body() body: { channel?: unknown }, @Req() req: Req_) {
    return this.firstHire.requestUpgrade(id, { id: req.user.sub, role: req.user.role }, linkChannel(body?.channel));
  }

  /** "Copy link" beside the guarantee upgrade send button (23 Dec 2026): same roles and checks; sends nothing. */
  @Post('placements/:id/guarantee-upgrade/copy')
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'ceo')
  @RequirePermission('placement', 'read')
  copyUpgrade(@Param('id') id: string, @Req() req: Req_) {
    return this.firstHire.copyUpgradeLink(id, { id: req.user.sub, role: req.user.role });
  }
}

import { BadRequestException, Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { ContactOutcomeClock } from './contact-outcome.clock';
import { ContactOutcomeReportService } from './contact-outcome-report.service';
import { ContactOutcomeService } from './contact-outcome.service';
import { outcomeOptions } from './contact-outcomes';
import { MatchCallService } from '../matchmaking/match-call.service';

type Authed = Request & { user: JwtPayload };

/**
 * Contact outcomes (owner, 21 Dec 2026). The list for the screens, the outcome a call agent still owes, the end-of-day sweep of
 * chats without an outcome, corrections, and the "Leads today" report. Finance, HR, the Quality Auditor and field agents are refused.
 */
@Controller()
@UseGuards(JwtAuthGuard, RbacGuard)
export class ContactOutcomeController {
  constructor(
    private readonly outcomes: ContactOutcomeService,
    private readonly reports: ContactOutcomeReportService,
    private readonly clock: ContactOutcomeClock,
    private readonly switches: RuntimeSwitchService,
    private readonly modules: ModuleRef,
  ) {}

  @Get('contact-outcomes/options')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  options() {
    return outcomeOptions();
  }

  /**
   * The answered call this call agent has not picked an outcome for (null when none). `gate` says whether the full-screen outcome box
   * is on (runtime switch `outcome_gate`, default on): call agents only; Team Lead, Manager and CEO get gate false and pending null.
   */
  @Get('contact-outcomes/pending')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  async pending(@Req() req: Authed) {
    const agent = req.user.role === 'call_agent';
    const pending = agent ? await this.outcomes.pendingFor(req.user.sub) : null;
    const gate = agent && (await this.switches.isOn('outcome_gate'));
    if (!pending?.matchCall) return { pending, gate };
    // 28 Dec 2026: a Matches call asks the same job questions here. If they cannot be read, the normal list still works.
    const matchQuestions = await this.modules.get(MatchCallService, { strict: false }).questions(req.user, pending.callRecordId).catch(() => null);
    return { pending: { ...pending, matchQuestions }, gate };
  }

  /** Chats he replied to today that have no outcome (the sweep before Log out). */
  @Get('contact-outcomes/sweep')
  @RequireRoles('call_agent')
  async sweep(@Req() req: Authed) {
    return { chats: await this.outcomes.chatsWithoutOutcome(req.user.sub, this.clock.now()) };
  }

  /** His own numbers today, for the Home card. */
  @Get('contact-outcomes/mine')
  @RequireRoles('call_agent')
  mine(@Req() req: Authed) {
    return this.reports.mine({ id: req.user.sub, role: req.user.role }, this.clock.now());
  }

  /** Change an outcome: the agent his own the same IST day; later only his Team Lead, Manager or the CEO, with a reason. */
  @Post('contact-outcomes/:id/correct')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  async correct(@Param('id') id: string, @Body() body: Record<string, unknown>, @Req() req: Authed) {
    if (!body || typeof body !== 'object') throw new BadRequestException('A body is required');
    const row = await this.outcomes.correct({ id: req.user.sub, role: req.user.role }, id, body, body.correctionReason, this.clock.now());
    return { id: row.id, outcome: row.outcome, corrected: true };
  }

  @Get('reports/contact-outcomes')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  report(@Query('from') from: string | undefined, @Query('to') to: string | undefined, @Query('groupBy') groupBy: string | undefined, @Req() req: Authed) {
    return this.reports.report({ id: req.user.sub, role: req.user.role }, { from, to, groupBy }, this.clock.now());
  }
}

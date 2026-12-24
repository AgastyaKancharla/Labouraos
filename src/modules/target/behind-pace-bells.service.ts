import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { Staff } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { getCalendarPartsInTimezone, getPeriodBoundaries, getTimezoneForCity } from '../../common/time/period-boundary';
import { NotificationService } from '../notification/notification.service';
import { NotificationSourcesService } from '../notification/notification-sources.service';
import { TargetOverviewService } from './target-overview.service';
import { NOT_OWNER_ACCOUNT } from '../staff/owner-account';
import { CallScorecardSummary, ScorecardService } from './scorecard.service';
import { istYmd } from './scorecard-weeks';

/** The pace check is heavy (every agent's month), so the bell sweep runs it at most this often. */
export const BEHIND_PACE_CHECK_EVERY_MS = 60 * 60 * 1000;

/**
 * Guide, Monthly targets: "Agents who fall behind pace are flagged to their
 * Team Lead and Manager." Uses the same pace check as the target screens
 * ("Behind"), with the Settings values (behindPaceStartDay, default day 8;
 * behindPaceThresholdPercent, default 80% of where the target should be by
 * today; neither number is in the guide). An agent behind pace is on the bell
 * of their Team Lead, their Manager and the CEO (owner decision 12 Nov: "The
 * CEO also gets a bell when an agent falls behind pace"); one bell per agent
 * and recipient, cleared by itself once they are back on pace or the month
 * ends. The targets are counts, so the bell says counts (never money for the
 * Team Lead or Manager).
 *
 * Call agents (Team Lead redesign, owner 21 Dec 2026; audit point 13, confirmed): they are judged on the scorecard
 * and no longer have a monthly `Target` row, so the old check never rang for them (or, where an old row was still
 * written by the plan split, rang in the old language). A call agent is now "behind" when his scorecard points are
 * RED (the same red as the Scorecards page, the Manager's watch list and the CEO's "agents behind") AND more than
 * half of his period has passed (`scorecardBehindLine`): a week's points target is for the whole week, so everyone
 * is red on Monday morning and a bell then would only be noise. Field agents keep the month check below.
 */
@Injectable()
export class BehindPaceBellsService implements OnModuleInit {
  private readonly logger = new Logger(BehindPaceBellsService.name);
  private lastRunAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly overview: TargetOverviewService,
    private readonly notifications: NotificationService,
    private readonly sources: NotificationSourcesService,
    /** Call agents' scorecards. Without it (older unit tests) call agents fall back to the month check. */
    @Optional() private readonly scorecards?: ScorecardService,
  ) {}

  onModuleInit(): void {
    this.sources.registerRequestSource('behind pace', (now) => this.sweepIfDue(now));
  }

  async sweepIfDue(now: Date): Promise<unknown> {
    if (now.getTime() - this.lastRunAt < BEHIND_PACE_CHECK_EVERY_MS) return { skipped: true };
    this.lastRunAt = now.getTime();
    return this.sweep(now);
  }

  async sweep(now: Date): Promise<{ behind: number; opened: number; cleared: number }> {
    const dir = await this.sources.directory();
    const agents = await this.prisma.staff.findMany({ where: { role: { in: ['call_agent', 'field_agent'] }, status: 'active', ...NOT_OWNER_ACCOUNT } });
    const drafts = [];
    let behind = 0;
    const cards = this.scorecards ? await this.callCards(agents.filter((a) => a.role === 'call_agent').map((a) => a.id), now) : null;
    for (const agent of agents) {
      const onScorecard = cards !== null && agent.role === 'call_agent';
      const result = onScorecard ? scorecardBehindLine(cards.get(agent.id) ?? null, now) : await this.check(agent, now);
      if (!result) continue;
      behind += 1;
      const chain = dir.chainOf(agent.id);
      // The CEO at the top of the agent's line; an agent with no line reaches every active CEO.
      const ceos = chain.ceo ? [chain.ceo] : dir.ceos();
      drafts.push(
        ...this.sources.drafts(
          [chain.teamLead, chain.manager, ...ceos],
          {
            kind: 'behind_pace',
            title: onScorecard ? `${agent.name} (${agent.code}) is behind on the scorecard` : `${agent.name} (${agent.code}) is behind pace this month`,
            body: result,
            subjectType: 'staff_pace',
            subjectId: agent.id,
          },
          { id: agent.id },
        ),
      );
    }
    const { opened, cleared } = await this.notifications.reconcileKind('behind_pace', drafts, () => ({ reason: 'back_on_pace' }), now);
    return { behind, opened, cleared };
  }

  private async callCards(ids: string[], now: Date): Promise<Map<string, CallScorecardSummary>> {
    try {
      return await this.scorecards!.callSummaries(ids, { now });
    } catch (err) {
      this.logger.warn(`Scorecard pace check failed: ${(err as Error).message}`);
      return new Map();
    }
  }

  /** The metrics behind pace, in words ("Placements closed: 2 of 12, should be 5 by now"), or null when on pace. */
  private async check(agent: Staff, now: Date): Promise<string | null> {
    try {
      const timezone = getTimezoneForCity(agent.city || 'Bengaluru');
      const parts = getCalendarPartsInTimezone(now, timezone);
      const period = getPeriodBoundaries(parts.year, parts.month, timezone);
      const actor = { sub: agent.id, role: agent.role, email: agent.email, code: agent.code, teamLeadId: agent.teamLeadId };
      const result = await this.overview.buildSingleAgentOverview(agent, parts.year, parts.month, period, actor, now);
      if (!result.isBehindPace) return null;
      const lines = Object.values(result.metrics)
        .filter((m) => m.direction === 'higher_is_better' && m.isBehindPace)
        .map((m) => `${m.label}: ${m.achieved ?? 0} of ${m.effectiveTarget}, about ${Math.ceil(m.expectedPace ?? 0)} by now`);
      return lines.join(' · ') || 'Behind on this month’s targets';
    } catch (err) {
      this.logger.warn(`Pace check failed for ${agent.code}: ${(err as Error).message}`);
      return null;
    }
  }
}

/**
 * A call agent's behind line, or null when no bell is due: his scorecard points are red and more than half of the
 * period's days have passed (a Monday to Saturday week: from Thursday; a month: from the 16th or 17th). Points only.
 */
export function scorecardBehindLine(card: CallScorecardSummary | null, now: Date): string | null {
  if (!card || card.rag !== 'red' || card.pointsTarget === null || !card.fromYmd || !card.toYmd) return null;
  const day = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`) / 86_400_000;
  const today = istYmd(now);
  const total = day(card.toYmd) - day(card.fromYmd) + 1;
  const passed = Math.min(total, day(today) - day(card.fromYmd) + 1);
  if (passed * 2 <= total) return null;
  return `Scorecard points: ${card.points} of ${card.pointsTarget} · ${card.periodLabel.split(' · ')[0]}`;
}

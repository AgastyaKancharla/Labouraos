import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../common/auth/jwt-auth.guard';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequireRoles } from '../../../common/rbac/roles.decorator';
import { CeoScoreboardClock } from '../../ceo-scoreboard/ceo-scoreboard.clock';
import { scoreboardRange } from '../../ceo-scoreboard/ceo-scoreboard.service';
import { istDayKey } from '../ist-day';
import { agentFacts, ringsSince } from './agents.read';
import { AGENT_CELLS, agentRow, agentsToShow, agentsTotal, type AgentCell } from './agents.rules';

/** CEO Home section 2 "Agents": one row per call agent. CEO only. Counts of people, calls and chats; no rupees. */
@Controller('ceo/home/agents')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class CeoHomeAgentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CeoScoreboardClock,
  ) {}

  private async agents(from?: string, to?: string) {
    const range = scoreboardRange(from, to, this.clock.now());
    const days = { from: istDayKey(range.from), to: istDayKey(range.lastDay) };
    const since = await ringsSince(this.prisma);
    const facts = agentsToShow(await agentFacts(this.prisma, { from: range.from, to: range.to, fromDay: days.from, lastDay: days.to }, since));
    // Set only when rings began part-way through these days (or after them), so the screen can say so.
    const liveRingsSince = since && since > range.from ? since.toISOString() : null;
    return { days, facts, liveRingsSince };
  }

  @Get()
  @RequireRoles('ceo')
  async get(@Query('from') from?: string, @Query('to') to?: string) {
    const { days, facts, liveRingsSince } = await this.agents(from, to);
    // A switched-off login has no row, but the Total (and the list behind it) keeps what they did in these days.
    const everyone = facts.map(agentRow);
    const rows = everyone.filter((_, i) => !facts[i].off);
    return {
      ...days,
      loggedIn: rows.filter((r) => r.loggedIn).length,
      worked: rows.filter((r) => r.worked).length,
      liveRingsSince,
      rows,
      total: agentsTotal(everyone),
      switchedOff: facts.filter((f) => f.off).map((f) => f.name),
    };
  }

  /** The list behind a number: one agent's, or every agent's (the Total row) when `staffId` is not given. */
  @Get('list')
  @RequireRoles('ceo')
  async list(@Query('cell') cell?: string, @Query('staffId') staffId?: string, @Query('from') from?: string, @Query('to') to?: string) {
    if (!cell || !(AGENT_CELLS as readonly string[]).includes(cell)) throw new BadRequestException('cell is not one of the known values');
    const { facts } = await this.agents(from, to);
    const rows = facts.filter((f) => !staffId || f.staffId === staffId).flatMap((f) => f.lists[cell as AgentCell]);
    return { count: rows.length, rows };
  }
}

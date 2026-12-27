import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { CeoScoreboardClock } from './ceo-scoreboard.clock';
import { CeoScoreboardService } from './ceo-scoreboard.service';
import { filterContacts, parseContactFilter, toContactRow } from './contact-split';
import { SECTION1_BOXES, type Section1Box } from './section1';
import { filterNeeds, NEEDS_FILTERS, toNeedRow, type NeedsFilter } from './needs-us-now';

/**
 * The CEO's scoreboard (owner, 21 Dec 2026). CEO only: it carries rupee totals, so no one else is let in.
 * `?date=` is one IST day; `?from=&to=` (23 Dec 2026) is the page's date range, both days included.
 */
@Controller('ceo/scoreboard')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class CeoScoreboardController {
  constructor(
    private readonly scoreboard: CeoScoreboardService,
    private readonly clock: CeoScoreboardClock,
  ) {}

  @Get()
  @RequireRoles('ceo')
  get(@Query('date') date?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.scoreboard.scoreboard(from || date, this.clock.now(), to);
  }

  /**
   * The list behind a number of "Leads" (renamed from "People who contacted us"; owner, 27 Dec 2026): the people the number counts, one row each.
   * The filter (`channel`, `novelty`, `state`, `reach`, `step`, `line`) is the same one the counts use, so a number equals its list.
   * `needs` (all, chat, missed, both) opens the "Needs us now" strip's list instead: everyone waiting on us right now, ALL days
   * (the days chosen are ignored), oldest wait first.
   * `box` (job_seekers, businesses, open_vacancies, calls_made, rings), with an optional `line`, opens a section 1 list.
   */
  @Get('contacts')
  @RequireRoles('ceo')
  async contacts(
    @Query('date') date?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('channel') channel?: string,
    @Query('novelty') novelty?: string,
    @Query('state') state?: string,
    @Query('reach') reach?: string,
    @Query('step') step?: string,
    @Query('line') line?: string,
    @Query('needs') needs?: string,
    @Query('box') box?: string,
  ) {
    if (box) {
      const lines: readonly string[] | undefined = Object.prototype.hasOwnProperty.call(SECTION1_BOXES, box) ? SECTION1_BOXES[box as Section1Box] : undefined;
      if (!lines || (line && !lines.includes(line))) throw new BadRequestException('box or line is not one of the known values');
      const { from: first, to: last, rows } = await this.scoreboard.section1List(box as Section1Box, line || undefined, from || date, this.clock.now(), to);
      return { scope: 'records' as const, box, from: first, to: last, count: rows.length, people: rows };
    }
    if (needs !== undefined && needs !== '' && !(NEEDS_FILTERS as readonly string[]).includes(needs)) throw new BadRequestException('needs is not one of the known values');
    const filter = parseContactFilter({ channel, novelty, state, reach, step, line });
    if (!filter) throw new BadRequestException('channel, novelty, state, reach, step or line is not one of the known values');
    const { from: first, to: last, people, needs: waiting } = await this.scoreboard.contactPeople(from || date, this.clock.now(), to);
    if (needs) {
      const rows = filterNeeds(waiting, needs as NeedsFilter);
      return { scope: 'needs' as const, from: first, to: last, count: rows.length, people: rows.map(toNeedRow) };
    }
    const rows = filterContacts(people, filter);
    return { scope: 'range' as const, from: first, to: last, count: rows.length, people: rows.map(toContactRow) };
  }
}

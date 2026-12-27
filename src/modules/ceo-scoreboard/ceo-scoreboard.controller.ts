import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { CeoScoreboardClock } from './ceo-scoreboard.clock';
import { CeoScoreboardService } from './ceo-scoreboard.service';
import { filterContacts, parseContactFilter, toContactRow } from './contact-split';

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
   * The list behind a number of "People who contacted us" (owner, 27 Dec 2026, B09): the people the number counts, one row each.
   * The filter (`channel`, `novelty`, `state`, `reach`, `step`) is the same one the counts use, so a number equals its list.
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
  ) {
    const filter = parseContactFilter({ channel, novelty, state, reach, step });
    if (!filter) throw new BadRequestException('channel, novelty, state, reach or step is not one of the known values');
    const { from: first, to: last, people } = await this.scoreboard.contactPeople(from || date, this.clock.now(), to);
    const rows = filterContacts(people, filter);
    return { from: first, to: last, count: rows.length, people: rows.map(toContactRow) };
  }
}

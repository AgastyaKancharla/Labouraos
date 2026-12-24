import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { CeoScoreboardClock } from './ceo-scoreboard.clock';
import { CeoScoreboardService } from './ceo-scoreboard.service';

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
}

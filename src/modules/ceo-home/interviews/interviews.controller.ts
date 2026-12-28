import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequireRoles } from '../../../common/rbac/roles.decorator';
import { JwtPayload } from '../../../common/auth/jwt-payload.interface';
import { scoreboardRange } from '../../ceo-scoreboard/ceo-scoreboard.service';
import { ConsentClock } from '../../consent/consent-clock';
import { CeoHomeInterviewsRead } from './interviews.read';

/** CEO Home section 5 "Interviews and joinings". CEO only: it carries rupee totals. `?from=&to=` are IST days, both included. */
@Controller('ceo/home/interviews')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class CeoHomeInterviewsController {
  constructor(
    private readonly reader: CeoHomeInterviewsRead,
    private readonly clock: ConsentClock,
  ) {}

  @Get()
  @RequireRoles('ceo')
  get(@Req() req: { user: JwtPayload }, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reader.read(req.user, scoreboardRange(from, to, this.clock.now()));
  }
}

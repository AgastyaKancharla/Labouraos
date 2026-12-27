import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../common/auth/jwt-auth.guard';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequireRoles } from '../../../common/rbac/roles.decorator';
import { CeoScoreboardClock } from '../../ceo-scoreboard/ceo-scoreboard.clock';
import { scoreboardRange } from '../../ceo-scoreboard/ceo-scoreboard.service';
import { istDayKey } from '../ist-day';
import { fieldSummary } from './field.read';

/** CEO Home section 7 "Field". CEO only. */
@Controller('ceo/home/field')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class CeoHomeFieldController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CeoScoreboardClock,
  ) {}

  @Get()
  @RequireRoles('ceo')
  async get(@Query('from') from?: string, @Query('to') to?: string) {
    const range = scoreboardRange(from, to, this.clock.now());
    return { from: istDayKey(range.from), to: istDayKey(range.lastDay), ...(await fieldSummary(this.prisma, range)) };
  }
}

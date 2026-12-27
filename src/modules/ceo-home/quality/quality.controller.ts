import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../common/auth/jwt-auth.guard';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequireRoles } from '../../../common/rbac/roles.decorator';
import { RuntimeSwitchService } from '../../../common/runtime-switch/runtime-switch.service';
import { CeoScoreboardClock } from '../../ceo-scoreboard/ceo-scoreboard.clock';
import { scoreboardRange } from '../../ceo-scoreboard/ceo-scoreboard.service';
import { PricingService } from '../../pricing/pricing.service';
import { istDayKey } from '../ist-day';
import { qualitySummary } from './quality.read';

/** CEO Home section 8 "Quality and system". CEO only. No rupees. */
@Controller('ceo/home/quality')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class CeoHomeQualityController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly switches: RuntimeSwitchService,
    private readonly clock: CeoScoreboardClock,
  ) {}

  @Get()
  @RequireRoles('ceo')
  async get(@Query('from') from?: string, @Query('to') to?: string) {
    const now = this.clock.now();
    const range = scoreboardRange(from, to, now);
    const [summary, switches] = await Promise.all([qualitySummary(this.prisma, await this.pricing.current(), range, now), this.switches.list()]);
    return {
      from: istDayKey(range.from),
      to: istDayKey(range.lastDay),
      ...summary,
      switches: switches.map((s) => ({ key: s.key, label: s.label, value: s.value, default: s.default, changedAt: s.changedAt })),
    };
  }
}

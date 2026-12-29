import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../common/auth/jwt-auth.guard';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequireRoles } from '../../../common/rbac/roles.decorator';
import { SHORT_BREAKS_PER_DAY } from '../../attendance/attendance-reports.service';
import { AttendanceService } from '../../attendance/attendance.service';
import { productionTargetSeconds } from '../../attendance/day-rules';
import { WorkingDaysService } from '../../attendance/working-days.service';
import { CeoScoreboardClock } from '../../ceo-scoreboard/ceo-scoreboard.clock';
import { scoreboardRange } from '../../ceo-scoreboard/ceo-scoreboard.service';
import { PricingService } from '../../pricing/pricing.service';
import { istDayKey } from '../ist-day';
import { staffDayRows } from './staff-day.read';
import { teamTotals } from './staff-day.rules';

/** CEO Home section 3 "Staff day": every person's day, and the team's sums. CEO only. */
@Controller('ceo/home/staff-day')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class CeoHomeStaffDayController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attendance: AttendanceService,
    private readonly workingDays: WorkingDaysService,
    private readonly pricing: PricingService,
    private readonly clock: CeoScoreboardClock,
  ) {}

  @Get()
  @RequireRoles('ceo')
  async get(@Query('from') from?: string, @Query('to') to?: string) {
    const now = this.clock.now();
    const range = scoreboardRange(from, to, now);
    const policy = await this.pricing.current();
    const { days, rows } = await staffDayRows(this.prisma, this.attendance, this.workingDays, policy, { fromDay: istDayKey(range.from), lastDay: istDayKey(range.lastDay) }, now);
    return {
      shift: {
        start: policy.shiftStart,
        end: policy.shiftEnd,
        graceMinutes: policy.lateGraceMinutes,
        productionSeconds: productionTargetSeconds(policy),
        shortBreaks: SHORT_BREAKS_PER_DAY,
        shortBreakMinutes: policy.shortBreakMinutes,
        lunchMinutes: policy.lunchMinutes,
      },
      days,
      // A switched-off login has no line of its own; the team's sums keep what they did.
      rows: rows.filter((r) => !r.off),
      switchedOff: [...new Set(rows.filter((r) => r.off).map((r) => r.name))],
      team: teamTotals(rows),
    };
  }
}

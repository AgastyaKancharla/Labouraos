import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { StaffDayService } from './staff-day.service';

type Authed = Request & { user: JwtPayload };

/**
 * Agent day (owner, 21 Dec 2026): read only, counts only (no rupee amount, no phone number). The CEO sees every agent,
 * a Manager their tree, a Team Lead their own team; HR and everyone else are refused at the route.
 */
@Controller('staff-day')
@UseGuards(JwtAuthGuard, RbacGuard)
export class StaffDayController {
  constructor(private readonly staffDay: StaffDayService) {}

  /** Every call and field agent the viewer may open, with the status right now. */
  @Get()
  @RequireRoles('ceo', 'manager', 'team_lead')
  agents(@Req() req: Authed) {
    return this.staffDay.agents({ id: req.user.sub, role: req.user.role });
  }

  /** One agent's day. `date` is an IST day, YYYY-MM-DD (default today). */
  @Get(':staffId')
  @RequireRoles('ceo', 'manager', 'team_lead')
  day(@Req() req: Authed, @Param('staffId') staffId: string, @Query('date') date?: string) {
    return this.staffDay.day({ id: req.user.sub, role: req.user.role }, staffId, date);
  }
}

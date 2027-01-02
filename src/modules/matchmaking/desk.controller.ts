import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { queryText } from '../../common/http/plain-query';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { MatchDeskService } from './desk.service';
import { DESK_ROLES } from './matchmaking.types';

type Authed = Request & { user: JwtPayload };

/** The matchmaker desk, read side (owner, 28 Dec 2026). Same scope as the Matches tab; no phone numbers (the CEO alone sees the job seeker's) and no totals in rupees. */
@Controller('matches/desk')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles(...DESK_ROLES)
export class DeskController {
  constructor(private readonly desk: MatchDeskService) {}

  @Get('summary')
  summary(@Query('from') from: unknown, @Query('to') to: unknown, @Req() req: Authed) {
    return this.desk.summary(req.user, queryText(from, 'from') ?? undefined, queryText(to, 'to') ?? undefined);
  }

  @Get('by-work')
  byWork(@Req() req: Authed) {
    return this.desk.byWork(req.user);
  }

  @Get('by-work/:tradeKey/people')
  peopleOfWork(@Param('tradeKey') tradeKey: string, @Req() req: Authed) {
    return this.desk.peopleOfWork(req.user, tradeKey);
  }

  @Get('side-by-side')
  sideBySide(@Req() req: Authed) {
    return this.desk.sideBySide(req.user);
  }

  @Get('by-business')
  byBusiness(@Req() req: Authed) {
    return this.desk.byBusiness(req.user);
  }

  @Get('by-business/:id')
  business(@Param('id') id: string, @Req() req: Authed) {
    return this.desk.business(req.user, id);
  }

  @Get('interviews')
  interviews(@Query('tab') tab: unknown, @Req() req: Authed) {
    return this.desk.interviews(req.user, queryText(tab, 'tab') ?? 'today');
  }

  @Get('close-to-refund')
  closeToRefund(@Req() req: Authed) {
    return this.desk.closeToRefund(req.user);
  }
}

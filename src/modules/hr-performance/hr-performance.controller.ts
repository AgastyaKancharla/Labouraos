import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrPerformanceService } from './hr-performance.service';

type AuthedRequest = Request & { user: JwtPayload };

/** Probation, reviews, improvement plans and the scorecard view (HR waves 5 and 6). HR and the CEO only. */
@Controller('hr/performance')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('hr', 'ceo')
@UseInterceptors(PiiMaskingInterceptor, HrAuditInterceptor)
export class HrPerformanceController {
  constructor(private readonly performance: HrPerformanceService) {}

  private actor(req: AuthedRequest) {
    return { id: req.user.sub, role: req.user.role };
  }

  private monthOf(year?: string, month?: string) {
    const now = new Date(Date.now() + 5.5 * 3600_000);
    return { year: year ? Number(year) : now.getUTCFullYear(), month: month ? Number(month) : now.getUTCMonth() + 1 };
  }

  @Get('probation')
  probation(@Query('withinDays') withinDays?: string) {
    return this.performance.probationBoard(new Date(), withinDays ? Number(withinDays) : undefined);
  }

  @Get('scorecards')
  scorecards(@Query('year') year?: string, @Query('month') month?: string) {
    const m = this.monthOf(year, month);
    return this.performance.scorecardBoard(m.year, m.month, new Date());
  }

  @Get('people/:id/scorecard')
  scorecard(@Param('id', ParseUUIDPipe) id: string, @Query('year') year?: string, @Query('month') month?: string) {
    const m = this.monthOf(year, month);
    return this.performance.scorecard(id, m.year, m.month, new Date());
  }

  @Get('people/:id/reviews')
  reviews(@Param('id', ParseUUIDPipe) id: string) {
    return this.performance.reviewsFor(id);
  }

  @Post('people/:id/reviews')
  createReview(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.performance.createReview(id, body, this.actor(req), new Date());
  }

  @Post('reviews/:id/share')
  share(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.performance.shareReview(id, this.actor(req), new Date());
  }

  @Get('people/:id/pips')
  pips(@Param('id', ParseUUIDPipe) id: string) {
    return this.performance.pipsFor(id);
  }

  @Post('people/:id/pips')
  createPip(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.performance.createPip(id, body, this.actor(req));
  }

  @Post('pips/:id/check-ins')
  checkIn(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.performance.addCheckIn(id, body, this.actor(req), new Date());
  }

  @Put('pips/:id/close')
  closePip(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.performance.closePip(id, body, this.actor(req), new Date());
  }
}

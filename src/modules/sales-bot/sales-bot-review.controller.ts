import { Controller, Get, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { SalesBotReviewService } from './sales-bot-review.service';

type Authed = Request & { user: JwtPayload };

/** "What to improve" on the CEO's Inyora tab (owner, 29 Dec 2026). CEO only; IST days, both included; no phone number in any answer. */
@Controller('sales-bot/reviews')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class SalesBotReviewController {
  constructor(private readonly reviews: SalesBotReviewService) {}

  @Get('report')
  report(@Query('from') from?: string, @Query('to') to?: string) {
    return this.reviews.report(from, to);
  }

  /** Every chat of these days with its review, for the owner to pass on (at most 31 days). */
  @Get('download')
  async download(@Req() req: Authed, @Res({ passthrough: true }) res: Response, @Query('from') from?: string, @Query('to') to?: string) {
    const file = await this.reviews.download(req.user.sub, from, to);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    return file.csv;
  }

  /** The people behind a number of the report. */
  @Get()
  list(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('outcome') outcome?: string,
    @Query('reason') reason?: string,
    @Query('doubt') doubt?: string,
    @Query('mistake') mistake?: string,
  ) {
    return this.reviews.list(from, to, { outcome, reason, doubt, mistake });
  }
}

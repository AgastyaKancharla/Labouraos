import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { VacancyListService } from './vacancy-list.service';

/**
 * The new Vacancies pages (owner, locked 28 Dec 2026). CEO and call agent only for now: the owner said Team Lead and
 * Manager come later, so their existing screens and routes are unchanged.
 */
@Controller('lists/vacancies')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo', 'call_agent')
export class VacancyListController {
  constructor(private readonly list: VacancyListService) {}

  /** The CEO's three tiles. The call agent page has none. */
  @Get('summary')
  @RequireRoles('ceo')
  summary() {
    return this.list.summary();
  }

  @Get()
  all(@Query() query: Record<string, unknown>, @Req() req: Request & { user: JwtPayload }) {
    return this.list.list(req.user, query);
  }

  /** "He wants this". */
  @Post(':id/interest')
  interest(@Param('id') id: string, @Body() body: Record<string, unknown>, @Req() req: Request & { user: JwtPayload }) {
    return this.list.interest(req.user, id, body ?? {});
  }
}

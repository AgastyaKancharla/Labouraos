import { Controller, Get, Query, Req, Res, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { BusinessListService, ListQuery } from './business-list.service';

type Authed = Request & { user: JwtPayload };
const ROLES = ['ceo', 'manager', 'team_lead', 'call_agent'] as const;
const actor = (req: Authed) => ({ id: req.user.sub, role: req.user.role });

/** The Businesses list (28 Dec 2026). Field agents, HR, Finance and the Quality Auditor never open it. */
@Controller('lists/businesses')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class BusinessListController {
  constructor(private readonly list: BusinessListService) {}

  @Get()
  @RequireRoles(...ROLES)
  rows(@Req() req: Authed, @Query() query: ListQuery) {
    return this.list.rows(actor(req), query);
  }

  @Get('summary')
  @RequireRoles(...ROLES)
  summary(@Req() req: Authed, @Query() query: ListQuery) {
    return this.list.summary(actor(req), query);
  }

  @Get('facets')
  @RequireRoles(...ROLES)
  facets(@Req() req: Authed, @Query() query: ListQuery) {
    return this.list.filterCounts(actor(req), query);
  }

  /** Nobody below Manager downloads a list. */
  @Get('export')
  @RequireRoles('ceo', 'manager')
  async export(@Req() req: Authed, @Query() query: ListQuery, @Res({ passthrough: true }) res: Response) {
    const file = await this.list.export(actor(req), query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    return file.csv;
  }
}

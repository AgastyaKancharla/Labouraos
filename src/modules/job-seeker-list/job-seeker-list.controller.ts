import { Controller, Get, Query, Req, Res, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { JobSeekerListService, ListViewer } from './job-seeker-list.service';
import { ListRole } from './job-seeker-list.types';

type Authed = Request & { user: JwtPayload };
const viewerOf = (req: Authed): ListViewer => ({ id: req.user.sub, role: req.user.role as ListRole });

/** The one job seeker list of every office portal. What each role sees is worked out in the service. */
@Controller('lists/job-seekers')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo', 'manager', 'team_lead', 'call_agent')
@UseInterceptors(PiiMaskingInterceptor)
export class JobSeekerListController {
  constructor(private readonly lists: JobSeekerListService) {}

  @Get()
  rows(@Req() req: Authed, @Query() q: Record<string, unknown>) {
    return this.lists.rows(viewerOf(req), q);
  }

  @Get('summary')
  summary(@Req() req: Authed, @Query() q: Record<string, unknown>) {
    return this.lists.summary(viewerOf(req), q);
  }

  @Get('facets')
  facets(@Req() req: Authed, @Query() q: Record<string, unknown>) {
    return this.lists.facets(viewerOf(req), q);
  }

  @Get('export')
  @RequireRoles('ceo', 'manager')
  async export(@Req() req: Authed, @Query() q: Record<string, unknown>, @Res({ passthrough: true }) res: Response) {
    const file = await this.lists.export(viewerOf(req), q);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    return file.csv;
  }
}

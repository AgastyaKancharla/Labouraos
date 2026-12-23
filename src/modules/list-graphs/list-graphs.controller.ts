import { Controller, Get, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { stripMoney } from '../../common/rbac/money-visibility';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { ManagerRecordsService } from '../screens-manager/manager-records.service';
import { RecordSection, parseSection } from '../screens-manager/record-section-scope';
import { TeamLeadRecordsService } from '../screens-team-lead/team-lead-records.service';
import { GraphRequest, ListGraphsService } from './list-graphs.service';
import { parseDays } from './list-graphs.rules';

type Authed = Request & { user: JwtPayload };
interface GraphQuery {
  days?: unknown;
  section?: unknown;
}

const viewerOf = (req: Authed) => ({ id: req.user.sub, role: req.user.role });

/**
 * Owner, 23 Dec 2026: the graph strips on the Job Seekers and Businesses pages. Three small controllers, one per portal
 * prefix (the pages are shared by the CEO, the Manager and the Team Lead). Only the CEO's carries rupees; the Manager's
 * and the Team Lead's counts are passed through stripMoney by hand (the Team Lead is not stripped by the interceptor).
 * The paths start with `graphs/`, so they can never meet `job-seekers/:id` or `businesses/:id`.
 */
@Controller('ceo')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
@UseInterceptors(PiiMaskingInterceptor)
export class CeoListGraphsController {
  constructor(private readonly graphs: ListGraphsService) {}

  private request(req: Authed, q: GraphQuery): GraphRequest {
    return { days: parseDays(q.days), money: true, viewer: viewerOf(req), section: 'all', scope: async () => null };
  }

  @Get('graphs/job-seekers')
  @RequireRoles('ceo')
  jobSeekers(@Req() req: Authed, @Query() q: GraphQuery) {
    return this.graphs.jobSeekers(this.request(req, q));
  }

  @Get('graphs/businesses')
  @RequireRoles('ceo')
  businesses(@Req() req: Authed, @Query() q: GraphQuery) {
    return this.graphs.businesses(this.request(req, q));
  }
}

@Controller('manager')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('manager')
@UseInterceptors(PiiMaskingInterceptor)
export class ManagerListGraphsController {
  constructor(
    private readonly graphs: ListGraphsService,
    private readonly records: ManagerRecordsService,
  ) {}

  private request(req: Authed, q: GraphQuery): GraphRequest {
    const days = parseDays(q.days);
    const section: RecordSection = parseSection(q.section);
    const viewer = viewerOf(req);
    return {
      days,
      money: false,
      viewer,
      section,
      scope: async () => {
        const s = await this.records.sectionScope(viewer);
        return section === 'unassigned' ? s.unassigned : s.team;
      },
    };
  }

  @Get('graphs/job-seekers')
  @RequireRoles('manager')
  async jobSeekers(@Req() req: Authed, @Query() q: GraphQuery) {
    return stripMoney(await this.graphs.jobSeekers(this.request(req, q)));
  }

  @Get('graphs/businesses')
  @RequireRoles('manager')
  async businesses(@Req() req: Authed, @Query() q: GraphQuery) {
    return stripMoney(await this.graphs.businesses(this.request(req, q)));
  }
}

@Controller('team-lead')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('team_lead')
@UseInterceptors(PiiMaskingInterceptor)
export class TeamLeadListGraphsController {
  constructor(
    private readonly graphs: ListGraphsService,
    private readonly records: TeamLeadRecordsService,
  ) {}

  private request(req: Authed, q: GraphQuery): GraphRequest {
    const days = parseDays(q.days);
    const section: RecordSection = parseSection(q.section);
    const viewer = viewerOf(req);
    return {
      days,
      money: false,
      viewer,
      section,
      scope: async () => {
        const s = await this.records.scope(viewer);
        return section === 'unassigned' ? s.unassigned : s.team;
      },
    };
  }

  @Get('graphs/job-seekers')
  @RequireRoles('team_lead')
  async jobSeekers(@Req() req: Authed, @Query() q: GraphQuery) {
    return stripMoney(await this.graphs.jobSeekers(this.request(req, q)));
  }

  @Get('graphs/businesses')
  @RequireRoles('team_lead')
  async businesses(@Req() req: Authed, @Query() q: GraphQuery) {
    return stripMoney(await this.graphs.businesses(this.request(req, q)));
  }
}

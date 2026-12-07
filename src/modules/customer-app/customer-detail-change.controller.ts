import { Body, Controller, Get, HttpCode, HttpStatus, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { CustomerDetailChangeService, DetailSubjectType } from './customer-detail-change.service';

type Authed = Request & { user: JwtPayload };

const SUBJECTS: Record<string, DetailSubjectType> = { 'job-seekers': 'job_seeker', referrals: 'referral' };

function subjectTypeOf(segment: string): DetailSubjectType {
  const type = SUBJECTS[segment];
  if (!type) throw new NotFoundException('Not found');
  return type;
}

/**
 * Staff side of "Change of details" from the Laboura app (owner, 7 Dec 2026): a name, date of birth
 * or gender a job seeker or partner changed that does not match his ID check. The Team Lead of his
 * team, a Manager (own tree) or the CEO sees the requested values and approves or rejects them.
 */
@Controller('identity')
@UseGuards(JwtAuthGuard, RbacGuard)
export class CustomerDetailChangeController {
  constructor(private readonly changes: CustomerDetailChangeService) {}

  @Get(':subjects/:id/detail-changes')
  @RequireRoles('team_lead', 'manager', 'ceo')
  list(@Req() req: Authed, @Param('subjects') subjects: string, @Param('id') id: string) {
    return this.changes.list({ id: req.user.sub, role: req.user.role }, subjectTypeOf(subjects), id);
  }

  @Post(':subjects/:id/detail-changes/:changeId/decision')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('team_lead', 'manager', 'ceo')
  decide(
    @Req() req: Authed,
    @Param('subjects') subjects: string,
    @Param('id') id: string,
    @Param('changeId') changeId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.changes.decide({ id: req.user.sub, role: req.user.role }, subjectTypeOf(subjects), id, changeId, body ?? {});
  }
}

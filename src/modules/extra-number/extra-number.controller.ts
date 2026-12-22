import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { LINK_SENDING_ROLES } from '../message/link-channel';
import { ExtraNumberService } from './extra-number.service';

type Authed = Request & { user: JwtPayload };
type NumberBody = { phone?: unknown; name?: unknown; relation?: unknown; useFor?: unknown };
type SendBody = { purpose?: unknown; extraNumberId?: unknown; phone?: unknown; save?: unknown; channel?: unknown };

/** Who sees a record's extra numbers (whole numbers, like its main phone). */
const READ_ROLES = ['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'] as const;
/** Who adds, changes and removes them: call agents (owner, 21 Dec 2026) and the seniors who already edit these records. */
const EDIT_ROLES = ['call_agent', 'team_lead', 'manager', 'ceo'] as const;

/**
 * Extra numbers and "send to another number" on a business (owner, 21 Dec 2026). A call agent may add numbers to any
 * business he speaks to by phone (like adding a vacancy or sending the ₹499 link), so the scope is the business read
 * scope: a Team Lead only his team's, a Manager only his tree's (RbacGuard).
 */
@Controller('businesses')
@UseGuards(JwtAuthGuard, RbacGuard)
export class BusinessExtraNumberController {
  constructor(private readonly extra: ExtraNumberService) {}

  @Get(':id/extra-numbers')
  @RequireRoles(...READ_ROLES)
  @RequirePermission('business', 'read')
  list(@Param('id') id: string) {
    return this.extra.list('business', id);
  }

  @Post(':id/extra-numbers')
  @RequireRoles(...EDIT_ROLES)
  @RequirePermission('business', 'read')
  add(@Param('id') id: string, @Body() body: NumberBody, @Req() req: Authed) {
    return this.extra.add({ id: req.user.sub, role: req.user.role }, 'business', id, body ?? {});
  }

  @Patch(':id/extra-numbers/:numberId')
  @RequireRoles(...EDIT_ROLES)
  @RequirePermission('business', 'read')
  update(@Param('id') id: string, @Param('numberId') numberId: string, @Body() body: NumberBody, @Req() req: Authed) {
    return this.extra.update({ id: req.user.sub, role: req.user.role }, 'business', id, numberId, body ?? {});
  }

  @Delete(':id/extra-numbers/:numberId')
  @RequireRoles(...EDIT_ROLES)
  @RequirePermission('business', 'read')
  remove(@Param('id') id: string, @Param('numberId') numberId: string, @Req() req: Authed) {
    return this.extra.remove({ id: req.user.sub, role: req.user.role }, 'business', id, numberId);
  }

  /** The agreement link (as "Send agreement link" / "Resend link") or the ₹499 payment link, once, to another number. */
  @Post(':id/send-to-other-number')
  @RequireRoles(...LINK_SENDING_ROLES, 'team_lead', 'manager', 'ceo')
  @RequirePermission('business', 'read')
  send(@Param('id') id: string, @Body() body: SendBody, @Req() req: Authed) {
    return this.extra.sendToOtherNumber({ id: req.user.sub, role: req.user.role }, 'business', id, body ?? {});
  }
}

/** The same for a job seeker (owner: "Both"). Edits need the job seeker write scope (a Team Lead: his team's). */
@Controller('job-seekers')
@UseGuards(JwtAuthGuard, RbacGuard)
export class JobSeekerExtraNumberController {
  constructor(private readonly extra: ExtraNumberService) {}

  @Get(':id/extra-numbers')
  @RequireRoles(...READ_ROLES)
  @RequirePermission('job_seeker', 'read')
  list(@Param('id') id: string) {
    return this.extra.list('job_seeker', id);
  }

  @Post(':id/extra-numbers')
  @RequireRoles(...EDIT_ROLES)
  @RequirePermission('job_seeker', 'write')
  add(@Param('id') id: string, @Body() body: NumberBody, @Req() req: Authed) {
    return this.extra.add({ id: req.user.sub, role: req.user.role }, 'job_seeker', id, body ?? {});
  }

  @Patch(':id/extra-numbers/:numberId')
  @RequireRoles(...EDIT_ROLES)
  @RequirePermission('job_seeker', 'write')
  update(@Param('id') id: string, @Param('numberId') numberId: string, @Body() body: NumberBody, @Req() req: Authed) {
    return this.extra.update({ id: req.user.sub, role: req.user.role }, 'job_seeker', id, numberId, body ?? {});
  }

  @Delete(':id/extra-numbers/:numberId')
  @RequireRoles(...EDIT_ROLES)
  @RequirePermission('job_seeker', 'write')
  remove(@Param('id') id: string, @Param('numberId') numberId: string, @Req() req: Authed) {
    return this.extra.remove({ id: req.user.sub, role: req.user.role }, 'job_seeker', id, numberId);
  }

  /** The registration link or the payment link (as "Send registration link" / "Send payment link"), once, to another number of HIS. */
  @Post(':id/send-to-other-number')
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('job_seeker', 'write')
  send(@Param('id') id: string, @Body() body: SendBody, @Req() req: Authed) {
    return this.extra.sendToOtherNumber({ id: req.user.sub, role: req.user.role }, 'job_seeker', id, body ?? {});
  }
}

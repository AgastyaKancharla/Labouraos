import { Body, Controller, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { VacancyMarksService } from './vacancy-marks.service';

/**
 * Results on the vacancy work card (owner, 26 Dec 2026). Call agents, field agents, Team Leads, Managers and the CEO; Finance,
 * HR and the Quality Auditor are refused. The service checks that the actor can see both records.
 */
@Controller('vacancy-marks')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
export class VacancyMarksController {
  constructor(private readonly marks: VacancyMarksService) {}

  /** A result for one person on one vacancy: interested | no_answer | call_back | not_for_job | not_looking | never_call | wrong_number. */
  @Post()
  record(@Body() body: Record<string, unknown>, @Req() req: Request & { user: JwtPayload }) {
    return this.marks.record(req.user, body ?? {});
  }

  /** Undo a result: the agent who made it, the same day; a Team Lead, Manager or the CEO any time. */
  @Post(':id/undo')
  undo(@Param('id') id: string, @Body() body: { reason?: string }, @Req() req: Request & { user: JwtPayload }) {
    return this.marks.undo(req.user, id, body?.reason);
  }
}

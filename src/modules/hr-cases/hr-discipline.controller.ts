import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrDisciplineService } from './hr-discipline.service';
import { queryText } from '../../common/http/plain-query';

type AuthedRequest = Request & { user: JwtPayload };
const actorOf = (req: AuthedRequest) => ({ id: req.user.sub, role: req.user.role });

/**
 * HR-Discipline (plan PR 25). HR and the CEO only; the service decides who may open which case (a case about
 * the HR person is the CEO's alone) and who may record a termination or an appeal decision (the CEO).
 */
@Controller('hr/discipline')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('hr', 'ceo')
@UseInterceptors(PiiMaskingInterceptor, HrAuditInterceptor)
export class HrDisciplineController {
  constructor(private readonly discipline: HrDisciplineService) {}

  @Get()
  @RequireRoles('hr', 'ceo')
  list(@Req() req: AuthedRequest, @Query('status') status?: unknown, @Query('staffId') staffId?: unknown) {
    return this.discipline.list(actorOf(req), { status: queryText(status, 'status'), staffId: queryText(staffId, 'staffId') }, new Date());
  }

  @Get(':id')
  @RequireRoles('hr', 'ceo')
  one(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.discipline.get(actorOf(req), id, new Date());
  }

  @Post()
  @RequireRoles('hr', 'ceo')
  open(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.discipline.open(actorOf(req), body, new Date());
  }

  @Post(':id/reply')
  @RequireRoles('hr', 'ceo')
  reply(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.discipline.reply(actorOf(req), id, body, new Date());
  }

  @Post(':id/hearing')
  @RequireRoles('hr', 'ceo')
  hearing(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.discipline.setHearing(actorOf(req), id, body, new Date());
  }

  @Post(':id/decision')
  @RequireRoles('hr', 'ceo')
  decision(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.discipline.decide(actorOf(req), id, body, new Date());
  }

  @Post(':id/appeal')
  @RequireRoles('hr', 'ceo')
  appeal(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.discipline.appeal(actorOf(req), id, new Date());
  }

  @Post(':id/appeal-decision')
  @RequireRoles('hr', 'ceo')
  appealDecision(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.discipline.decideAppeal(actorOf(req), id, body, new Date());
  }

  @Post(':id/close')
  @RequireRoles('hr', 'ceo')
  close(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.discipline.close(actorOf(req), id, new Date());
  }
}

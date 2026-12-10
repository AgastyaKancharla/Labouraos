import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { HrAuditInterceptor } from './hr-audit.interceptor';
import { HrExitService } from './hr-exit.service';

type AuthedRequest = Request & { user: JwtPayload };

/**
 * Exits (HR wave 4). HR and the CEO only; every route is audited by `HrAuditInterceptor`. Dates, the exit
 * checklist, the exit interview, the rehire mark and the settlement's status and due date: never an amount
 * (the money stays on the Finance routes, and the default-deny masking strips money keys from an HR answer anyway).
 */
@Controller('hr/exits')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('hr', 'ceo')
@UseInterceptors(PiiMaskingInterceptor, HrAuditInterceptor)
export class HrExitsController {
  constructor(private readonly exits: HrExitService) {}

  @Post()
  @RequireRoles('hr', 'ceo')
  start(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.exits.start(body, { id: req.user.sub, role: req.user.role }, new Date());
  }

  @Get()
  @RequireRoles('hr', 'ceo')
  list(@Query('status') status?: string) {
    return this.exits.list(status, new Date());
  }

  @Get(':id')
  @RequireRoles('hr', 'ceo')
  one(@Param('id', ParseUUIDPipe) id: string) {
    return this.exits.one(id, new Date());
  }

  @Put(':id')
  @RequireRoles('hr', 'ceo')
  update(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.exits.update(id, body, { id: req.user.sub, role: req.user.role }, new Date());
  }

  @Post(':id/close')
  @RequireRoles('hr', 'ceo')
  close(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.exits.close(id, req.user, new Date());
  }
}

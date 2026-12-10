import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { HrAuditInterceptor } from './hr-audit.interceptor';
import { HrChecklistService } from './hr-checklist.service';
import { HrPeopleService } from './hr-people.service';

type AuthedRequest = Request & { user: JwtPayload };

/**
 * HR-People and HR-Person (HR wave 1d). HR and the CEO only; every route is audited by `HrAuditInterceptor`
 * (reads too) and no answer holds a salary, a customer or the CEO's own record. Edits and reveals also write
 * their own audit row in the service (field names, never values).
 */
@Controller('hr/people')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('hr', 'ceo')
@UseInterceptors(PiiMaskingInterceptor, HrAuditInterceptor)
export class HrPeopleController {
  constructor(
    private readonly people: HrPeopleService,
    private readonly checklists: HrChecklistService,
  ) {}

  @Get()
  @RequireRoles('hr', 'ceo')
  list(@Query('q') q?: string, @Query('role') role?: string, @Query('status') status?: string) {
    return this.people.list({ q, role, status });
  }

  @Get(':id')
  @RequireRoles('hr', 'ceo')
  person(@Param('id', ParseUUIDPipe) id: string) {
    return this.people.person(id);
  }

  @Put(':id/profile')
  @RequireRoles('hr', 'ceo')
  updateProfile(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.people.updateProfile(id, body, { id: req.user.sub, role: req.user.role }, new Date());
  }

  @Put(':id/documents/:kind')
  @RequireRoles('hr', 'ceo')
  setDocument(@Param('id', ParseUUIDPipe) id: string, @Param('kind') kind: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.people.setDocument(id, kind, body, { id: req.user.sub, role: req.user.role });
  }

  @Post(':id/reveal')
  @RequireRoles('hr', 'ceo')
  reveal(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: { field?: unknown }) {
    return this.people.reveal(id, body?.field, { id: req.user.sub, role: req.user.role }, new Date());
  }

  /** One person's onboarding or exit checklist (HR wave 3). */
  @Get(':id/checklist/:list')
  @RequireRoles('hr', 'ceo')
  checklist(@Param('id', ParseUUIDPipe) id: string, @Param('list') list: string) {
    return this.checklists.forPerson(id, list, new Date());
  }

  @Put(':id/checklist/:list/:key')
  @RequireRoles('hr', 'ceo')
  markStep(@Param('id', ParseUUIDPipe) id: string, @Param('list') list: string, @Param('key') key: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.checklists.mark(id, list, key, body, { id: req.user.sub, role: req.user.role }, new Date());
  }
}

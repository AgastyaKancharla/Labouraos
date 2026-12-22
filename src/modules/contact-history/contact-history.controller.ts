import { Controller, Get, Param, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { ContactHistoryService } from './contact-history.service';

type Authed = Request & { user: JwtPayload };

/** "Calls and chats" (owner, 22 Dec 2026). Read only. Field agents, HR, Finance and the Quality Auditor never open it. */
@Controller('contact-history')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class ContactHistoryController {
  constructor(private readonly history: ContactHistoryService) {}

  private actor(req: Authed) {
    return { id: req.user.sub, role: req.user.role };
  }

  /** Every call and missed call, newest first. */
  @Get('calls')
  @RequireRoles('ceo', 'manager', 'team_lead', 'call_agent')
  calls(@Req() req: Authed, @Query() query: Record<string, unknown>) {
    return this.history.calls(this.actor(req), query);
  }

  /** People by name, number or code, registered or not. */
  @Get('people')
  @RequireRoles('ceo', 'manager', 'team_lead', 'call_agent')
  people(@Req() req: Authed, @Query('q') q?: string) {
    return this.history.find(this.actor(req), q);
  }

  /** One person: every call, chat message, link, payment and outcome, newest first. */
  @Get('person/:ref')
  @RequireRoles('ceo', 'manager', 'team_lead', 'call_agent')
  person(@Req() req: Authed, @Param('ref') ref: string, @Query('before') before?: string) {
    return this.history.person(this.actor(req), ref, before);
  }
}

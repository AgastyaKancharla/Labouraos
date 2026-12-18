import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { CallbackLeadService } from './callback-lead.service';

type Authed = Request & { user: JwtPayload };
type LeadBody = { kind?: unknown; data?: unknown; name?: unknown; mobile?: unknown; note?: unknown; callBackAt?: unknown };

/**
 * "Call back later" leads (owner, 19 Dec 2026). Call agents only, and only their own leads (by the sign-in, never an
 * id in the request): another agent's lead is 404. A lead is not a job seeker and never counts as a registration.
 */
@Controller('callback-leads')
@UseGuards(JwtAuthGuard, RbacGuard)
export class CallbackLeadController {
  constructor(private readonly leads: CallbackLeadService) {}

  @Get()
  @RequireRoles('call_agent')
  async mine(@Req() req: Authed) {
    return { leads: await this.leads.mine(req.user.sub) };
  }

  @Post()
  @RequireRoles('call_agent')
  create(@Req() req: Authed, @Body() body: LeadBody) {
    return this.leads.create(req.user.sub, body ?? {});
  }

  @Patch(':id')
  @RequireRoles('call_agent')
  update(@Req() req: Authed, @Param('id') id: string, @Body() body: LeadBody) {
    return this.leads.update(req.user.sub, id, body ?? {});
  }

  @Post(':id/done')
  @HttpCode(200)
  @RequireRoles('call_agent')
  done(@Req() req: Authed, @Param('id') id: string, @Body() body: { jobSeekerId?: unknown }) {
    return this.leads.done(req.user.sub, id, body ?? {});
  }

  @Post(':id/drop')
  @HttpCode(200)
  @RequireRoles('call_agent')
  drop(@Req() req: Authed, @Param('id') id: string) {
    return this.leads.drop(req.user.sub, id);
  }
}

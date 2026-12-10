import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { SettlementService } from './settlement.service';

type AuthedRequest = Request & { user: JwtPayload };

/**
 * Full and final settlement (HR wave 4). The only routes that carry the amounts: Finance prepares and pays, the
 * CEO approves. HR, Managers, Team Leads and agents get 403. Every write is audited in the service.
 */
@Controller('finance')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo', 'finance')
@UseInterceptors(PiiMaskingInterceptor)
export class SettlementController {
  constructor(private readonly settlements: SettlementService) {}

  private actor(req: AuthedRequest) {
    return { id: req.user.sub, role: req.user.role };
  }

  @Get('settlements')
  @RequireRoles('ceo', 'finance')
  list() {
    return this.settlements.list(new Date());
  }

  // The static "settings" path is declared before any ":id" route.
  @Get('settlements/settings')
  @RequireRoles('ceo', 'finance')
  settings() {
    return this.settlements.settings();
  }

  @Put('settlements/settings')
  @RequireRoles('ceo')
  setSettings(@Req() req: AuthedRequest, @Body() body: { gratuityQualifyingYears?: unknown; leavePayEnabled?: unknown }) {
    return this.settlements.setSettings(body ?? {}, this.actor(req));
  }

  @Post('exits/:id/settlement')
  @RequireRoles('ceo', 'finance')
  @HttpCode(HttpStatus.OK)
  prepare(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.settlements.prepare(id, body ?? {}, this.actor(req), new Date());
  }

  @Put('settlements/:id/approve')
  @RequireRoles('ceo')
  approve(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: { netPaise?: unknown }) {
    return this.settlements.approve(id, body ?? {}, this.actor(req), new Date());
  }

  @Put('settlements/:id/paid')
  @RequireRoles('finance')
  paid(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: { paidRef?: unknown; paidOn?: unknown; paidFrom?: unknown }) {
    return this.settlements.markPaid(id, body ?? {}, this.actor(req), new Date());
  }
}

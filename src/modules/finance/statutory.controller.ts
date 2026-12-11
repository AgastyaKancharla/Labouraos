import { Body, Controller, Get, Post, Put, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { StatutoryService } from './statutory.service';

type AuthedRequest = Request & { user: JwtPayload };

/**
 * Statutory deduction settings (HR wave 1): PF, ESI, professional tax and labour welfare fund
 * switches, registration numbers and effective-dated rate sets. The CEO writes; the CEO and
 * Finance read. Everyone else (Manager, Team Lead, agents, any other role) gets 403.
 * Every write is audited in the service.
 */
@Controller('payroll/statutory')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo', 'finance')
@UseInterceptors(PiiMaskingInterceptor)
export class StatutoryController {
  constructor(private readonly statutory: StatutoryService) {}

  @Get()
  @RequireRoles('ceo', 'finance')
  view() {
    return this.statutory.view(new Date());
  }

  @Post('rates')
  @RequireRoles('ceo')
  setRate(@Req() req: AuthedRequest, @Body() body: { kind?: unknown; effectiveFromMonth?: unknown; params?: unknown; note?: unknown }) {
    return this.statutory.setRate(body ?? {}, { id: req.user.sub, role: req.user.role });
  }

  @Put('switches')
  @RequireRoles('ceo')
  setSwitches(@Req() req: AuthedRequest, @Body() body: { pf?: unknown; esi?: unknown; pt?: unknown; lwf?: unknown; reason?: unknown }) {
    return this.statutory.setSwitches(body ?? {}, { id: req.user.sub, role: req.user.role }, new Date());
  }

  /** Petrol allowance counts in PF and ESI wages (owner 11 Dec 2026): CEO only; the CA confirms first. */
  @Put('petrol-in-wages')
  @RequireRoles('ceo')
  setPetrolInWages(@Req() req: AuthedRequest, @Body() body: { included?: unknown; reason?: unknown }) {
    return this.statutory.setPetrolInWages(body ?? {}, { id: req.user.sub, role: req.user.role }, new Date());
  }

  @Put('registrations')
  @RequireRoles('ceo')
  setRegistrations(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.statutory.setRegistrations(body ?? {}, { id: req.user.sub, role: req.user.role }, new Date());
  }
}

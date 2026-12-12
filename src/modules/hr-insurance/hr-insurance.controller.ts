import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrInsuranceService } from './hr-insurance.service';

type AuthedRequest = Request & { user: JwtPayload };

/**
 * Group accident insurance (11 Dec 2026). HR and the CEO; only the CEO keeps the company policy. HR never sees the
 * sum insured. Every route is audited by `HrAuditInterceptor`; changes and reveals also write their own row (field names only).
 */
@Controller('hr')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('hr', 'ceo')
@UseInterceptors(PiiMaskingInterceptor, HrAuditInterceptor)
export class HrInsuranceController {
  constructor(private readonly insurance: HrInsuranceService) {}

  private actor(req: AuthedRequest) {
    return { id: req.user.sub, role: req.user.role };
  }

  @Get('insurance/policies')
  @RequireRoles('hr', 'ceo')
  listPolicies(@Req() req: AuthedRequest) {
    return this.insurance.listPolicies(this.actor(req));
  }

  @Post('insurance/policies')
  @RequireRoles('ceo')
  createPolicy(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.insurance.createPolicy(body, this.actor(req));
  }

  @Put('insurance/policies/:id')
  @RequireRoles('ceo')
  updatePolicy(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.insurance.updatePolicy(id, body, this.actor(req));
  }

  @Get('people/:id/insurance')
  @RequireRoles('hr', 'ceo')
  forPerson(@Param('id', ParseUUIDPipe) id: string) {
    return this.insurance.forPerson(id);
  }

  @Put('people/:id/insurance')
  @RequireRoles('hr', 'ceo')
  enrol(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.insurance.enrol(id, body, this.actor(req));
  }

  @Post('people/:id/insurance/end')
  @RequireRoles('hr', 'ceo')
  endCover(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.insurance.endCover(id, body, this.actor(req));
  }

  @Post('people/:id/insurance/reveal')
  @RequireRoles('hr', 'ceo')
  reveal(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.insurance.reveal(id, body, this.actor(req));
  }
}

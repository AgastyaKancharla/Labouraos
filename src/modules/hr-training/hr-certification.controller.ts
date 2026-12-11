import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrCertificationService } from './hr-certification.service';

type AuthedRequest = Request & { user: JwtPayload };

/** Week-1 certification (11 Dec 2026). HR and the CEO only; every route is audited by `HrAuditInterceptor`. */
@Controller('hr/certifications')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('hr', 'ceo')
@UseInterceptors(PiiMaskingInterceptor, HrAuditInterceptor)
export class HrCertificationController {
  constructor(private readonly certifications: HrCertificationService) {}

  private actor(req: AuthedRequest) {
    return { id: req.user.sub, role: req.user.role };
  }

  @Get()
  @RequireRoles('hr', 'ceo')
  list(@Query('status') status?: string) {
    return this.certifications.list(status);
  }

  @Post()
  @RequireRoles('hr', 'ceo')
  start(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.certifications.start(body, this.actor(req));
  }

  @Get(':id')
  @RequireRoles('hr', 'ceo')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.certifications.detail(id);
  }

  @Post(':id/decide')
  @RequireRoles('hr', 'ceo')
  decide(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.certifications.decide(id, body, this.actor(req));
  }
}

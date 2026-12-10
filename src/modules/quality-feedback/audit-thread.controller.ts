import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { AuditThreadService } from './audit-thread.service';

type Authed = Request & { user: JwtPayload };

/**
 * The chat on an audit, for the people who work on it: the agent's Team Lead, the call's auditors, the Manager of the
 * agent's tree and the CEO. Access is worked out on the server from the reporting line on every request; anyone else
 * is 404. (The agent's own door is `/me/quality/:auditId/messages`.)
 */
@Controller('quality/audits')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('team_lead', 'manager', 'ceo', 'quality_auditor')
@UseInterceptors(PiiMaskingInterceptor)
export class AuditThreadController {
  constructor(private readonly threads: AuditThreadService) {}

  private viewer(req: Authed) {
    return { id: req.user.sub, role: req.user.role };
  }

  /** The thread. Opening it marks it read for the viewer. */
  @Get(':auditId/messages')
  @RequireRoles('team_lead', 'manager', 'ceo', 'quality_auditor')
  read(@Req() req: Authed, @Param('auditId') auditId: string) {
    return this.threads.read(this.viewer(req), auditId);
  }

  /** `{ text }`, 1 to 500 characters, no phone number. */
  @Post(':auditId/messages')
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('team_lead', 'manager', 'ceo', 'quality_auditor')
  post(@Req() req: Authed, @Param('auditId') auditId: string, @Body() body: { text?: string }) {
    return this.threads.post(this.viewer(req), auditId, body, false);
  }
}

import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { AuditThreadService } from './audit-thread.service';
import { MyQualityService } from './my-quality.service';
import { QualityReviewService } from './quality-review.service';

type Authed = Request & { user: JwtPayload };

/**
 * "My quality" (audit feedback to agents, 9 Dec 2026): a call agent, a field agent or a Team Lead reads the audits of HIS OWN calls,
 * with the score and the comments. Own audits only, server-side: another person's audit is 404. Nothing here exports.
 */
@Controller('me/quality')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('call_agent', 'field_agent', 'team_lead')
@UseInterceptors(PiiMaskingInterceptor)
export class MyQualityController {
  constructor(
    private readonly quality: MyQualityService,
    private readonly threads: AuditThreadService,
    private readonly reviews: QualityReviewService,
  ) {}

  private actor(req: Authed) {
    return { id: req.user.sub, role: req.user.role };
  }

  /** His audits (newest first), this week and month, the last 8 weeks, what he misses most. `?month=`, `?page=`, `?summary=1`. */
  @Get()
  @RequireRoles('call_agent', 'field_agent', 'team_lead')
  list(@Req() req: Authed, @Query() query: Record<string, unknown>) {
    return this.quality.list(this.actor(req), query);
  }

  /** One of his audits: the form with his answers, every comment, the coaching step, history of the score. Marks it as seen. */
  @Get(':auditId')
  @RequireRoles('call_agent', 'field_agent', 'team_lead')
  detail(@Req() req: Authed, @Param('auditId') auditId: string) {
    return this.quality.detail(this.actor(req), auditId);
  }

  /** "I have read this": sets the time once. Required only for a critical fail. */
  @Post(':auditId/acknowledge')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('call_agent', 'field_agent', 'team_lead')
  acknowledge(@Req() req: Authed, @Param('auditId') auditId: string) {
    return this.quality.acknowledge(this.actor(req), auditId);
  }

  /** A message in the audit's chat (his own audit only, while the chat is open). `{ text }`, 1 to 500 characters, no phone number. */
  @Post(':auditId/messages')
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('call_agent', 'field_agent', 'team_lead')
  message(@Req() req: Authed, @Param('auditId') auditId: string, @Body() body: { text?: string }) {
    return this.threads.post(this.actor(req), auditId, body, true);
  }

  /** "I think this score is wrong": `{ reason }` (10 to 300 characters, no phone number). Once, within the review window of the audit. */
  @Post(':auditId/review')
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('call_agent', 'field_agent', 'team_lead')
  review(@Req() req: Authed, @Param('auditId') auditId: string, @Body() body: { reason?: string }) {
    return this.reviews.request(this.actor(req), auditId, body ?? {});
  }
}

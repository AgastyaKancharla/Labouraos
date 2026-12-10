import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { QualityReviewService } from './quality-review.service';

type Authed = Request & { user: JwtPayload };

/**
 * The three-way review of an audit, for the people in it: the person who decides (the auditor, the Manager's Quality
 * Auditor, the Manager or the CEO), the agent's Team Lead, the Manager of his tree and the CEO. Who may see or act is
 * worked out on the server from the reporting line on every request: a review outside the viewer's place is 404, a
 * step that is not his is 403. Agents ask for a review through `POST /me/quality/:auditId/review`.
 */
@Controller('quality/reviews')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('team_lead', 'manager', 'ceo', 'quality_auditor')
@UseInterceptors(PiiMaskingInterceptor)
export class QualityReviewController {
  constructor(private readonly reviews: QualityReviewService) {}

  private viewer(req: Authed) {
    return { id: req.user.sub, role: req.user.role };
  }

  /** `?status=open|with_manager|decided|closed|all` (default open). */
  @Get()
  @RequireRoles('team_lead', 'manager', 'ceo', 'quality_auditor')
  list(@Req() req: Authed, @Query() query: { status?: string }) {
    return this.reviews.list(this.viewer(req), query);
  }

  @Get(':id')
  @RequireRoles('team_lead', 'manager', 'ceo', 'quality_auditor')
  detail(@Req() req: Authed, @Param('id', ParseUUIDPipe) id: string) {
    return this.reviews.detail(this.viewer(req), id);
  }

  /** The person who decides: `{ decision: 'kept' }` or `{ decision: 'changed', answers, criticalFails, criticalNotes }`, plus `reason`. */
  @Post(':id/decide')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('team_lead', 'manager', 'ceo', 'quality_auditor')
  decide(@Req() req: Authed, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.reviews.decide(this.viewer(req), id, body ?? {});
  }

  /** The agent's Team Lead agrees with the decision. */
  @Post(':id/agree')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('team_lead')
  agree(@Req() req: Authed, @Param('id', ParseUUIDPipe) id: string) {
    return this.reviews.agree(this.viewer(req), id);
  }

  /** The agent's Team Lead asks the Manager to look again, within 2 working days of the decision: `{ reason }`. */
  @Post(':id/escalate')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('team_lead')
  escalate(@Req() req: Authed, @Param('id', ParseUUIDPipe) id: string, @Body() body: { reason?: string }) {
    return this.reviews.escalate(this.viewer(req), id, body ?? {});
  }
}

/** The tie-break of a review the Team Lead sent up: the Manager of the tree (the CEO when the Manager decided first). */
@Controller('manager/quality/reviews')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('manager', 'ceo')
@UseInterceptors(PiiMaskingInterceptor)
export class ManagerQualityReviewController {
  constructor(private readonly reviews: QualityReviewService) {}

  @Post(':id/decide')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('manager', 'ceo')
  decide(@Req() req: Authed, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.reviews.tieBreak({ id: req.user.sub, role: req.user.role }, id, body ?? {});
  }
}

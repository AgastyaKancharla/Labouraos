import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Req, Res, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrLettersService } from './hr-letters.service';
import { HrPoliciesService } from './hr-policies.service';

type AuthedRequest = Request & { user: JwtPayload };
const actorOf = (req: AuthedRequest) => ({ id: req.user.sub, role: req.user.role });

/**
 * Letter templates, policies and issued letters (HR wave 3). HR and the CEO; every route is audited by
 * `HrAuditInterceptor`. Approving wording and writing a letter that carries pay are CEO only, checked here by role
 * and again in the service. No answer to HR holds an amount.
 */
@Controller('hr')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('hr', 'ceo')
@UseInterceptors(PiiMaskingInterceptor, HrAuditInterceptor)
export class HrLettersController {
  constructor(
    private readonly letters: HrLettersService,
    private readonly policies: HrPoliciesService,
  ) {}

  @Get('letter-templates')
  @RequireRoles('hr', 'ceo')
  async templates() {
    return { ...(await this.letters.listTemplates()), placeholders: this.letters.placeholderCatalogue() };
  }

  /** CEO only: new wording for a template is always a new draft version. */
  @Post('letter-templates/:key/versions')
  @RequireRoles('ceo')
  newTemplateVersion(@Param('key') key: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.letters.createVersion(key, body, actorOf(req));
  }

  /** CEO only: marks one version approved. */
  @Put('letter-templates/:key/approve')
  @RequireRoles('ceo')
  approveTemplate(@Param('key') key: string, @Req() req: AuthedRequest, @Body() body: { version?: unknown }) {
    return this.letters.approveTemplate(key, body?.version, actorOf(req));
  }

  @Get('policies')
  @RequireRoles('hr', 'ceo')
  policyList() {
    return this.policies.list();
  }

  /** What a staff-facing sign-in gate would read: how many people still owe a signature. Counts only. */
  @Get('policies/pending-count')
  @RequireRoles('hr', 'ceo')
  pendingCount() {
    return this.policies.pendingCount();
  }

  @Post('policies/:key/versions')
  @RequireRoles('ceo')
  newPolicyVersion(@Param('key') key: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.policies.createVersion(key, body, actorOf(req));
  }

  @Put('policies/:key/approve')
  @RequireRoles('ceo')
  approvePolicy(@Param('key') key: string, @Req() req: AuthedRequest, @Body() body: { version?: unknown }) {
    return this.policies.approve(key, body?.version, actorOf(req));
  }

  /** The PDF of an issued letter (audited). A letter that carries pay is for the CEO only. Never cached. */
  @Get('letters/:id/file')
  @RequireRoles('hr', 'ceo')
  async letterFile(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Res() res: Response) {
    const file = await this.letters.file(id, actorOf(req));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${file.fileName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(file.body);
  }

  /** HR notes that the signed copy came back. */
  @Post('letters/:id/acknowledge')
  @RequireRoles('hr', 'ceo')
  acknowledge(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.letters.acknowledge(id, actorOf(req));
  }
}

import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { JOINER_LETTER_ANSWER } from '../../common/rbac/money-visibility';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrLettersService } from './hr-letters.service';
import { HrPoliciesService } from './hr-policies.service';
import { MAX_SCAN_BYTES, ScanUpload } from './letter.storage';

type AuthedRequest = Request & { user: JwtPayload };
const actorOf = (req: AuthedRequest) => ({ id: req.user.sub, role: req.user.role });
/** The answer is letters: HR keeps the amounts on the offer and appointment letter only (the service decides which). */
const letterAnswer = (req: AuthedRequest) => {
  (req as unknown as Record<string, unknown>)[JOINER_LETTER_ANSWER] = true;
};

/**
 * One person's letters and policy sign-off (HR wave 3), under /hr/people/:id. HR and the CEO, audited. HR makes
 * the letters that carry no pay; the CEO makes the ones that do (`money-letters`). The scan of a signed
 * acknowledgement is a PDF or photo kept in the private store.
 */
@Controller('hr/people')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('hr', 'ceo')
@UseInterceptors(PiiMaskingInterceptor, HrAuditInterceptor)
export class HrPersonLettersController {
  constructor(
    private readonly letters: HrLettersService,
    private readonly policies: HrPoliciesService,
  ) {}

  @Get(':id/letters')
  @RequireRoles('hr', 'ceo')
  list(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    letterAnswer(req);
    return this.letters.listForPerson(id, actorOf(req));
  }

  /** The filled-in text without making a letter (a letter that carries pay is refused for HR). */
  @Post(':id/letters/preview')
  @RequireRoles('hr', 'ceo')
  preview(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    letterAnswer(req);
    return this.letters.preview(id, body, actorOf(req));
  }

  /** Make a letter from an approved template. A template that carries pay is refused for HR. */
  @Post(':id/letters')
  @RequireRoles('hr', 'ceo')
  issue(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    letterAnswer(req);
    return this.letters.issue(id, body, actorOf(req));
  }

  /** CEO only: the same, for the offer and appointment letters that carry the pay annexure. */
  @Post(':id/money-letters')
  @RequireRoles('ceo')
  issueMoney(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.letters.issue(id, body, actorOf(req));
  }

  @Get(':id/policy-acceptances')
  @RequireRoles('hr', 'ceo')
  acceptances(@Param('id', ParseUUIDPipe) id: string) {
    return this.policies.forPerson(id);
  }

  /** Record the acknowledgement (JSON, or multipart with the signed scan in field `file`). */
  @Post(':id/policy-acceptances')
  @RequireRoles('hr', 'ceo')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_SCAN_BYTES } }))
  record(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>, @UploadedFile() file: ScanUpload | undefined) {
    return this.policies.record(id, body, file, actorOf(req));
  }

  /** Add the signed scan later, multipart field `file`. */
  @Post(':id/policy-acceptances/scan')
  @RequireRoles('hr', 'ceo')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_SCAN_BYTES } }))
  attachScan(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>, @UploadedFile() file: ScanUpload | undefined) {
    return this.policies.attachScan(id, body, file, actorOf(req));
  }

  @Get(':id/policy-acceptances/:acceptanceId/scan')
  @RequireRoles('hr', 'ceo')
  async scan(@Param('id', ParseUUIDPipe) id: string, @Param('acceptanceId', ParseUUIDPipe) acceptanceId: string, @Req() req: AuthedRequest, @Res() res: Response) {
    const file = await this.policies.scanFile(id, acceptanceId, actorOf(req));
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `inline; filename="${file.fileName.replace(/[^\w.-]+/g, '')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(file.body);
  }
}

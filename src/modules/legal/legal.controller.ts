import { BadRequestException, Controller, Get, Header, NotFoundException, Param, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { hidePercentInHtml, managerRecordWheres, managerSeesRecord } from '../../common/rbac/manager-scope';
import { stripMoney } from '../../common/rbac/money-visibility';
import { PRINTABLE_PAGE_CSP, printableCopyPage } from '../../common/printable-page';
import { isValidLegalCopyToken } from './legal-copy-link';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { Public } from '../../common/rbac/public.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { isLegalDocumentKey } from './legal-documents';
import { isLegalLanguage, LegalLanguage } from './legal-document.types';
import { LegalDocumentService, LegalSubjectType } from './legal-document.service';
import { latestAcceptances } from './acceptance-list';
import { formatDateTime12IST } from '../../common/time/clock12';

function languageOf(value: string | undefined): LegalLanguage {
  return isLegalLanguage(value) ? value : 'en';
}

const SUBJECTS: readonly LegalSubjectType[] = ['job_seeker', 'business', 'referral'];

/**
 * The legal documents (Master Guide rev 176). The texts and the company /
 * Grievance Officer block are public (every public page shows them); who
 * accepted which version is staff-only.
 */
@Controller('legal')
export class LegalController {
  constructor(
    private readonly legal: LegalDocumentService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * A Manager opens the versions and signed copies only of his own teams' people and of people with
   * no owner yet (owner decision 4 Dec 2026, as AGENTS.md §7 rev 182); anyone else's is 404.
   */
  private async assertManagerSees(user: JwtPayload | undefined, subjectType: string, subjectId: string): Promise<void> {
    if (user?.role !== 'manager') return;
    if (!(SUBJECTS as readonly string[]).includes(subjectType)) throw new NotFoundException('No such acceptance');
    const sees = await managerSeesRecord(this.prisma, await managerRecordWheres(this.prisma, user.sub), subjectType as LegalSubjectType, subjectId);
    if (!sees) throw new NotFoundException('No such acceptance');
  }

  @Get('company')
  @Public('public company details and Grievance Officer for every public page footer; no personal data')
  company(@Query('lang') lang?: string) {
    return this.legal.publicCompany(languageOf(lang));
  }

  @Get('documents/:key')
  @Public('public legal document text (In short + full text), in English; no personal data')
  document(@Param('key') key: string, @Query('lang') lang?: string, @Query('in') shownIn?: string) {
    if (!isLegalDocumentKey(key)) throw new NotFoundException('No such legal document');
    return this.legal.publicDocument(key, languageOf(lang), shownIn === 'app');
  }

  /** Which version each person accepted (C-JobSeeker, C-Business, C-Partner). Laboura Field reads it on the scoped status screen. */
  @Get('acceptances/:subjectType/:subjectId')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('manager', 'ceo', 'finance')
  async acceptances(@Param('subjectType') subjectType: string, @Param('subjectId') subjectId: string, @Req() req: Request & { user?: JwtPayload }) {
    if (!(SUBJECTS as readonly string[]).includes(subjectType)) throw new BadRequestException('subjectType must be job_seeker, business or referral');
    await this.assertManagerSees(req.user, subjectType, subjectId);
    const type = subjectType as LegalSubjectType;
    const [status, acceptances] = await Promise.all([this.legal.status(type, subjectId), this.legal.acceptances(type, subjectId)]);
    // A job seeker's repeated acceptance of the same text (two links, a retried payment step) is listed once (17 Nov).
    return { status, acceptances: type === 'job_seeker' ? latestAcceptances(acceptances) : acceptances };
  }

  /**
   * Item 12–13 (3 Dec 2026): the person's own signed copy, from a signed link (7 days) the app or
   * their page made. A printable page around the exact text they accepted; "Print or save as PDF".
   */
  @Get('copy/:id')
  @Public('token page: the job seeker, business or partner opens their own signed copy with the signed link')
  async copy(@Param('id') id: string, @Query('token') token: string | undefined, @Res() res: Response) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const found = isValidLegalCopyToken(id, token) ? await this.legal.acceptanceForCopy(id) : null;
    if (!found) {
      res.status(410).type('html').send('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Link ended</title></head><body style="font:16px system-ui,sans-serif;padding:24px;color:#0B1E4A"><h1 style="font-size:20px">This link has ended</h1><p>Open your signed copy again from the Laboura app, or ask Laboura for a new link.</p></body></html>');
      return;
    }
    const when = formatDateTime12IST(found.acceptedAt);
    res.setHeader('Content-Security-Policy', PRINTABLE_PAGE_CSP);
    res.type('html').send(printableCopyPage({
      title: 'Your signed copy · Laboura',
      acceptedLine: `Your signed copy · version ${found.version} · agreed on ${when} (India time) with a code sent to your phone`,
      innerHtml: found.html,
    }));
  }

  /** The exact text someone accepted (the signed copy): "View signed copy" on the staff screens. */
  @Get('acceptance-text/:id')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('manager', 'ceo')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'private, no-store')
  async text(@Param('id') id: string, @Req() req: Request & { user?: JwtPayload }) {
    if (req.user?.role === 'manager') {
      const acceptance = await this.prisma.legalAcceptance.findUnique({ where: { id }, select: { subjectType: true, subjectId: true } });
      if (!acceptance) throw new NotFoundException('No such acceptance');
      await this.assertManagerSees(req.user, acceptance.subjectType, acceptance.subjectId);
    }
    const html = await this.legal.acceptanceText(id);
    if (!html) throw new NotFoundException('No such acceptance');
    // A Manager sees no pricing: rupee amounts and percentages read "(hidden)" (owner decision 4 Dec 2026).
    return req.user?.role === 'manager' ? hidePercentInHtml(stripMoney(html)) : html;
  }
}

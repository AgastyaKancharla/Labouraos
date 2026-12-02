import { Controller, ForbiddenException, Get, Param, Post, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { printablePage, PRINTABLE_CSP } from '../../common/printable/printable-page';
import { Public } from '../../common/rbac/public.decorator';
import { LegalCopyService } from './legal-copy.service';

/** 3 Dec 2026 (items 12, 13): a person's own signed copy, by a 30-minute signed link. */
@Controller()
export class LegalCopyController {
  constructor(private readonly copies: LegalCopyService) {}

  @Get('legal-copy/:subjectType/:subjectId')
  @Public('token page: the person opens their own signed copy with the signed link token')
  async open(@Param('subjectType') subjectType: string, @Param('subjectId') subjectId: string, @Query('token') token: string | undefined, @Res() res: Response) {
    if (!this.copies.isValid(subjectType, subjectId, token)) throw new ForbiddenException('This copy link has expired. Ask for your copy again.');
    const copy = await this.copies.copyFor(subjectType, subjectId);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', PRINTABLE_CSP);
    res.send(printablePage(copy.html, copy.title));
  }

  /** From the registration, partner terms or agreement page: "Download your signed copy". */
  @Post('consent/:token/copy-link')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  linkFromRegistration(@Param('token') token: string) {
    return this.copies.linkFromRegistrationToken(token);
  }
}

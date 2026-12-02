import { Controller, Get, Headers, HttpException, Inject, NotFoundException, Optional, Param, Res } from '@nestjs/common';
import { Response } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PublicLinkStoreService } from '../../common/public-link-store.service';
import { Public } from '../../common/rbac/public.decorator';
import { CANDIDATE_PHOTO_LINK_TTL_SECONDS, CANDIDATE_PHOTO_STORAGE, CandidatePhotoStorage } from '../job-seeker/photo-storage';

/** Interviews in these states no longer show the candidate's photo. */
const PHOTO_HIDDEN_STATUSES = new Set(['cancelled', 'declined', 'no_reply']);

/**
 * 3 Dec 2026 (deep check item 30). The `interview_candidate_for_owner` WhatsApp
 * carries a Laboura link instead of a storage link that died after 5 minutes.
 * Each open checks the interview is still on and then sends the browser to a
 * fresh 5-minute photo link, so the photo itself is never left open on the web.
 * The Laboura link expires at the end of the interview day (India time).
 */
@Controller('candidate-photos')
export class CandidatePhotoController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly publicLinks: PublicLinkStoreService,
    @Optional() @Inject(CANDIDATE_PHOTO_STORAGE) private readonly photoStorage?: CandidatePhotoStorage,
  ) {}

  @Get(':token')
  @Public('token page: the business owner opens the candidate photo sent with his interview details')
  async open(@Param('token') token: string, @Headers('accept') accept: string | undefined, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const link = await this.publicLinks.findByToken(token);
      if (link.purpose !== 'candidate_photo' || link.subjectType !== 'interview') throw new NotFoundException('This photo link is not valid. Ask your Laboura agent to send it again.');
      const interview = await this.prisma.interview.findUnique({
        where: { id: link.subjectId },
        select: { status: true, jobSeeker: { select: { photoStoragePath: true } } },
      });
      if (!interview || PHOTO_HIDDEN_STATUSES.has(interview.status)) throw new NotFoundException('This interview is no longer booked, so the photo is not shown.');
      const path = interview.jobSeeker.photoStoragePath;
      if (!path || !this.photoStorage) throw new NotFoundException('The candidate photo is not available yet.');
      res.redirect(302, await this.photoStorage.signedUrl(path, CANDIDATE_PHOTO_LINK_TTL_SECONDS));
      return undefined;
    } catch (error) {
      if (!(error instanceof HttpException) || !accept?.includes('text/html')) throw error;
      res.status(error.getStatus());
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      const text = /expired/i.test(error.message)
        ? 'This photo link has expired. Ask your Laboura agent if you need it again.'
        : /revoked|not found|used/i.test(error.message) && !/interview|photo/i.test(error.message)
          ? 'This photo link is not valid. Ask your Laboura agent to send it again.'
          : error.message;
      return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Candidate photo · Laboura</title></head><body style="font-family:system-ui,sans-serif;max-width:520px;margin:24px auto;padding:0 16px"><h1 style="font-size:20px">Candidate photo</h1><p>${escapeHtml(text)}</p></body></html>`;
    }
  }
}

/** End of the interview's day in India (IST is UTC+5:30, no daylight saving). */
export function endOfInterviewDayIst(slotStartsAt: Date): Date {
  const offsetMs = 330 * 60 * 1000;
  const ist = new Date(slotStartsAt.getTime() + offsetMs);
  const endIst = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 23, 59, 59);
  return new Date(endIst - offsetMs);
}

function escapeHtml(value: string): string {
  const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return value.replace(/[&<>"']/g, (c) => entities[c] ?? c);
}

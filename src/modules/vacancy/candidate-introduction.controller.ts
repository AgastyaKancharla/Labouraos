import { Controller, Get, Headers, Param, Res } from '@nestjs/common';
import { Response } from 'express';
import { CandidateIntroductionService } from './candidate-introduction.service';
import { Public } from '../../common/rbac/public.decorator';

@Controller('candidate-introductions')
export class CandidateIntroductionController {
  constructor(private readonly introductions: CandidateIntroductionService) {}

  @Get(':token')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async redeem(
    @Param('token') token: string,
    @Headers('accept') accept: string | undefined,
    @Res({ passthrough: true }) response: Response,
    @Headers('user-agent') userAgent?: string,
  ) {
    // Item 29 (3 Dec 2026): WhatsApp's and other apps' link previews fetch the link before the owner
    // taps it. They get a plain title only: no profiles, and the 48 hours do not start.
    if (isLinkPreview(userAgent)) {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      return '<!doctype html><html><head><meta charset="utf-8"><title>Candidate profiles from Laboura</title><meta property="og:title" content="Candidate profiles from Laboura"><meta name="robots" content="noindex"></head><body></body></html>';
    }
    const { cards } = await this.introductions.redeemShareLink(token);
    if (accept?.includes('text/html')) {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      const html = cards.map((card) => `
        <article>
          ${card.photoUrl ? `<img src="${escapeHtml(card.photoUrl)}" alt="Candidate photo">` : ''}
          <h2>${escapeHtml(card.firstName)}, ${card.age}</h2>
          <p>${escapeHtml(card.trade)}, ${card.yearsExperience} years</p>
          <p>${card.languages.map(escapeHtml).join(', ')}</p>
          <p>${card.distanceKm === null ? 'Distance not known' : `${card.distanceKm} km away`}</p>
          <p>Expected salary: ₹${(card.expectedSalary.minPaise / 100).toLocaleString('en-IN')}–₹${(card.expectedSalary.maxPaise / 100).toLocaleString('en-IN')}</p>
          <ul>${card.matchReasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join('')}</ul>
        </article>`).join('');
      return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Candidate profiles</title></head><body><main><h1>Candidate profiles</h1>${html}</main></body></html>`;
    }
    return { cards };
  }
}

/** Link-preview fetchers (WhatsApp, Facebook, Telegram, Slack, Twitter/X, Skype, Discord, Google's). */
export function isLinkPreview(userAgent: string | undefined): boolean {
  return /whatsapp|facebookexternalhit|facebot|telegrambot|slackbot|twitterbot|skypeuripreview|discordbot|linkedinbot|googlebot|bingbot|embedly|preview/i.test(userAgent ?? '');
}

function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  };
  return value.replace(/[&<>"']/g, (character) => entities[character] ?? character);
}

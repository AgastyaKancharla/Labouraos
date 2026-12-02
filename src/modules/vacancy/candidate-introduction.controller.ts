import { Controller, Get, Headers, HttpException, Param, Res } from '@nestjs/common';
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
  ) {
    const wantsPage = Boolean(accept?.includes('text/html'));
    let cards: Awaited<ReturnType<CandidateIntroductionService['redeemShareLink']>>['cards'];
    try {
      ({ cards } = await this.introductions.redeemShareLink(token));
    } catch (error) {
      // 3 Dec (item 29): a phone browser gets a readable page, not raw JSON.
      if (!wantsPage || !(error instanceof HttpException)) throw error;
      response.status(error.getStatus());
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      return page('Candidate profiles', `<p class="note">${escapeHtml(error.message)}</p>`);
    }
    if (wantsPage) {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      const html = cards.map((card) => `
        <article>
          ${card.photoUrl ? `<img src="${escapeHtml(card.photoUrl)}" alt="Candidate photo">` : ''}
          <h2>${escapeHtml(card.firstName)}, ${card.age}</h2>
          <p>${escapeHtml(card.trade)}, ${card.yearsExperience} years</p>
          <p>${card.languages.map(escapeHtml).join(', ')}</p>
          <p>${card.distanceKm} km away</p>
          <p>Expected salary: ${salaryText(card.expectedSalary.minPaise, card.expectedSalary.maxPaise)}</p>
          <ul>${card.matchReasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join('')}</ul>
        </article>`).join('');
      const body = cards.length
        ? html + `<p class="next">Want to meet someone? Reply on WhatsApp with their first name, or call your Laboura agent, and we will book the interview. This page keeps working for 48 hours after you first open it.</p>`
        : `<p class="note">These candidates are no longer available. Your Laboura agent will send you new ones.</p>`;
      return page('Candidate profiles', body);
    }
    return { cards };
  }
}

const PAGE_STYLE = 'body{font-family:system-ui,sans-serif;margin:0;background:#f6f7f9;color:#1d2433}main{max-width:560px;margin:0 auto;padding:16px}'
  + 'h1{font-size:22px}article{background:#fff;border-radius:12px;padding:14px;margin:12px 0;box-shadow:0 1px 3px rgba(0,0,0,.08)}'
  + 'article img{width:96px;height:96px;object-fit:cover;border-radius:50%}h2{font-size:18px;margin:8px 0 4px}p{margin:4px 0}'
  + '.next,.note{background:#fff7e6;border-radius:12px;padding:12px;margin-top:16px}';

function page(title: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)} · Laboura</title><style>${PAGE_STYLE}</style></head><body><main><h1>${escapeHtml(title)}</h1>${body}</main></body></html>`;
}

/** 3 Dec (item 40): one figure for a fixed salary. */
function salaryText(minPaise: number, maxPaise: number): string {
  const r = (p: number) => `₹${(p / 100).toLocaleString('en-IN')}`;
  return maxPaise === minPaise ? r(minPaise) : `${r(minPaise)}–${r(maxPaise)}`;
}

function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  };
  return value.replace(/[&<>"']/g, (character) => entities[character] ?? character);
}

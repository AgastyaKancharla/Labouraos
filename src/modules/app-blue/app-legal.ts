import { calculateGst, calculatePlacementFee, formatINR } from '../../common/money/money';
import { fillPlaceholders, hashLegalText, placeholderValues, type LegalCompanyDetails, type LegalNumbers } from '../legal/legal-documents';
import { escapeHtml, renderInline, renderMarkdown } from '../legal/legal-markdown';
import type { LegalDocumentSource } from '../legal/legal-document.types';
import { APP_BUSINESS_AGREEMENT_EN } from './content/business-agreement.en';
import { APP_DATA_NOTICE_EN } from './content/data-notice.en';
import { APP_JOB_SEEKER_TERMS_EN } from './content/job-seeker-terms.en';
import { APP_LEGAL_KEYS, APP_LEGAL_VERSION, type AppLegalKey } from './app-legal.keys';

const SOURCES: Record<AppLegalKey, LegalDocumentSource> = {
  app_data_notice: APP_DATA_NOTICE_EN,
  app_job_seeker_terms: APP_JOB_SEEKER_TERMS_EN,
  app_business_agreement: APP_BUSINESS_AGREEMENT_EN,
};

export function isAppLegalKey(value: unknown): value is AppLegalKey {
  return typeof value === 'string' && (APP_LEGAL_KEYS as readonly string[]).includes(value);
}

const TO_BE_ADDED = { name: '[name to be added]', phone: '[phone to be added]' };
/** The address in the approved draft, when neither Settings nor the server name another one. */
const DRAFT_EMAIL = 'hello@laboura.com';

export interface AppLegalSection {
  /** As printed: "A1", "B5", "7", "Schedule 1". */
  number: string;
  title: string;
  html: string;
}

export interface RenderedAppLegal {
  key: AppLegalKey;
  version: string;
  language: 'en';
  title: string;
  /** "In short", as inline HTML. */
  summary: string[];
  sections: AppLegalSection[];
  /** The exact text that is agreed to and kept. */
  html: string;
  hash: string;
  /** Places the draft still leaves open. */
  openPlaces: string[];
}

function valuesFor(numbers: LegalNumbers, company: LegalCompanyDetails, contactEmail: string | null): Record<string, string> {
  const fee = calculatePlacementFee(1_500_000, numbers.placementFeePercent);
  const gst = calculateGst(fee, numbers.gstPercent);
  const clean = (value: string | null) => (value ? value.replace(/\s*[\r\n]+\s*/g, ', ').replace(/\|/g, '/').trim() : '');
  return {
    ...placeholderValues(numbers, company, 'en'),
    grievanceName: clean(company.grievanceOfficerName) || TO_BE_ADDED.name,
    grievancePhone: clean(company.grievanceOfficerPhone) || TO_BE_ADDED.phone,
    contactEmail: clean(company.grievanceOfficerEmail) || contactEmail || DRAFT_EMAIL,
    // No GST words while none is charged.
    gstExample: gst > 0 ? `. With ${numbers.gstPercent}% GST the total is ${formatINR(fee + gst)}` : '',
    penaltyWords: numbers.noBypassPenaltyPercent === 50 ? 'a further half of that fee' : `a further ${numbers.noBypassPenaltyPercent}% of that fee`,
  };
}

/** Clause numbers at the start of a line ("A1.1 …", "7.2 …", "S3. …") stand out, as in the approved pages. */
function clauses(markdown: string): string {
  return markdown.replace(/^((?:[AB]?\d+\.\d+)|(?:S\d+\.))\s+/gm, '**$1** ');
}

/** One of the app's own legal texts (DRAFT 2.0), with today's numbers and company details. */
export function renderAppLegal(key: AppLegalKey, numbers: LegalNumbers, company: LegalCompanyDetails, contactEmail: string | null = null): RenderedAppLegal {
  const source = SOURCES[key];
  const values = valuesFor(numbers, company, contactEmail);
  const body = fillPlaceholders(source.body, values);
  const title = fillPlaceholders(source.title, values);
  const summary = source.summary.map((line) => renderInline(fillPlaceholders(line, values)));
  const sections = body.split(/^## /m).slice(1).map((part) => {
    const [head = '', ...rest] = part.split('\n');
    const m = /^(Schedule \d+|[AB]?\d+)\.\s+(.*)$/.exec(head.trim());
    return { number: m?.[1] ?? '', title: m?.[2] ?? head.trim(), html: renderMarkdown(clauses(rest.join('\n'))) };
  });
  const html =
    `<article class="lb-legal" lang="en" data-document="${key}" data-template-version="${APP_LEGAL_VERSION}">` +
    `<header><h1>${escapeHtml(company.legalName)} — ${escapeHtml(title)}</h1><p class="lb-legal__version">Version ${APP_LEGAL_VERSION}</p></header>` +
    `<section class="lb-legal__short"><h2>In short</h2><ul>${summary.map((line) => `<li>${line}</li>`).join('')}</ul></section>` +
    `<section class="lb-legal__full">${sections.map((s) => `<h2>${escapeHtml(s.number)}. ${escapeHtml(s.title)}</h2>${s.html}`).join('')}</section></article>`;
  return {
    key, version: APP_LEGAL_VERSION, language: 'en', title, summary, sections, html, hash: hashLegalText(html),
    openPlaces: [...new Set(body.match(/\[[^\]\n]+\]/g) ?? [])],
  };
}

import { createHash } from 'crypto';
import { calculateGst, calculatePlacementFee, formatINR } from '../../common/money/money';
import { escapeHtml, renderInline, renderMarkdown } from './legal-markdown';
import { LegalDocumentSource, LegalLanguage } from './legal-document.types';
import { JOB_SEEKER_TERMS_EN } from './content/job-seeker-terms.en';
import { BUSINESS_AGREEMENT_EN } from './content/business-agreement.en';
import { REFERRAL_TERMS_EN } from './content/referral-terms.en';
import {
  applyChanges,
  BusinessPlanKey,
  JobSeekerPaymentKind,
  PaymentBox,
  businessPlanBox,
  businessTwoPartSource,
  jobSeekerPaymentBox,
  jobSeekerTwoPartSource,
} from './content/two-part-terms.en';
import { BUSINESS_APP_CHANGES, JOB_SEEKER_APP_CHANGES } from './content/app-terms.en';

/**
 * The three legal documents (Master Guide rev 176, decided 15 Nov), as
 * versioned content in English, the owner-approved text (English only,
 * rev 193). Acceptances recorded earlier in Kannada or Hindi keep the exact
 * text they accepted in LegalDocumentText (by its hash).
 *
 * Raising a version here makes everyone who accepted an older one accept the
 * new one the next time they open their link, Laboura Field or the app
 * (legal-acceptance.service.ts). A running job seeker guarantee keeps the
 * version it was paid under (job seeker terms 17.2); a paid placement keeps
 * the agreement version it was paid under (business agreement 17.1).
 */
export const LEGAL_DOCUMENT_KEYS = ['job_seeker_terms', 'business_agreement', 'referral_terms'] as const;
export type LegalDocumentKey = (typeof LEGAL_DOCUMENT_KEYS)[number];

export const LEGAL_DOCUMENT_VERSIONS: Record<LegalDocumentKey, string> = {
  // 1.2 (rev 211, 25 Nov): Consent → Selfie → Payment → ID check; the 30 days start after the ID check.
  // 1.3 (owner, 1 Dec 2026): no joining reward for job seekers (clause 10).
  // 1.4 (owner, 15 Dec 2026): the joining reward clause is removed
  // (old clause 10 is gone; old clauses 11-19 are now 10-18).
  // 1.5 (owner, 26 Dec 2026): sentences corrected to match the software, short permission words. Nobody on 1.4 is asked again.
  job_seeker_terms: '1.5',
  // 1.2 (rev 211, 25 Nov): clauses 3.2–3.4, automatic verification.
  // 1.3 (owner, 1 Dec 2026): the first hire ₹499 or the percentage fee with the guarantee (clauses 7, 8, 10).
  // 1.4 (owner, 2 Dec 2026): the no-bypass charge is one percent of the first month's salary in total
  // (bypassPercent = fee percent × (100 + penalty) / 100). Owner, 5 Dec 2026: the penalty stays 50%
  // on top of the fee (15% × 1.5 = 22.5%), from PricingPolicy.noBypassPenaltyPercent.
  business_agreement: '1.4',
  referral_terms: '1.0',
};

/** Older versions that count as accepting the current one: nothing in the deal changed, only wrong or long sentences. */
const STILL_ACCEPTED: Partial<Record<LegalDocumentKey, readonly string[]>> = { job_seeker_terms: ['1.4'] };
export function acceptsCurrent(key: LegalDocumentKey, version: string | null | undefined): boolean {
  return !!version && (version === LEGAL_DOCUMENT_VERSIONS[key] || (STILL_ACCEPTED[key] ?? []).includes(version));
}

/** Who accepts which document. */
export const LEGAL_DOCUMENT_FOR_SUBJECT: Record<'job_seeker' | 'business' | 'referral', LegalDocumentKey> = {
  job_seeker: 'job_seeker_terms',
  business: 'business_agreement',
  referral: 'referral_terms',
};

const SOURCES: Record<LegalDocumentKey, Record<LegalLanguage, LegalDocumentSource>> = {
  job_seeker_terms: { en: JOB_SEEKER_TERMS_EN },
  business_agreement: { en: BUSINESS_AGREEMENT_EN },
  referral_terms: { en: REFERRAL_TERMS_EN },
};

export function isLegalDocumentKey(value: unknown): value is LegalDocumentKey {
  return typeof value === 'string' && (LEGAL_DOCUMENT_KEYS as readonly string[]).includes(value);
}

export function legalDocumentSource(key: LegalDocumentKey, language: LegalLanguage): LegalDocumentSource {
  return SOURCES[key][language];
}

/** The company details the CEO enters in Settings; empty until Laboura is registered. */
export interface LegalCompanyDetails {
  legalName: string;
  cin: string | null;
  registeredOffice: string | null;
  gstin: string | null;
  grievanceOfficerName: string | null;
  grievanceOfficerPhone: string | null;
  grievanceOfficerEmail: string | null;
}

/** The Settings numbers the texts quote. Money in paise. */
export interface LegalNumbers {
  activationFeePaise: number;
  jobSeekerGuaranteeDays: number;
  offerReplyHours: number;
  maxHits: number;
  /** 1 Dec 2026: the business's first hire. */
  firstHireFeePaise: number;
  firstHireRefundDays: number;
  firstHireRefundTurnDowns: number;
  registrationLinkValidHours: number;
  paymentOnlyLinkMinutes: number;
  placementFeePercent: number;
  gstPercent: number;
  placementPaymentDueHours: number;
  interviewResultEscalateHours: number;
  replacementWindowDays: number;
  maxFreeReplacements: number;
  maxReplacementRejections: number;
  replacementSearchDays: number;
  claimReportDays: number;
  claimDecisionHours: number;
  noBypassMonths: number;
  noBypassPenaltyPercent: number;
  referralPayoutPaise: number;
  payoutDetailsCoolingHours: number;
  /** Switch terms_two_part: the first part of the two-part payment (PricingPolicy.firstPaymentPaise, ₹99), from legalNumbersFrom. */
  firstPartPaise?: number;
  /** Paid interviews in the app (the app's own wording only). Absent: the Settings defaults. */
  appSeekerInterviews?: number;
  appSeekerPayHours?: number;
  appFullPlanPeople?: number;
  appFreeRebookings?: number;
}

const NOT_YET: Record<LegalLanguage, string> = {
  en: 'to be added after registration',
};
const EFFECTIVE: Record<LegalLanguage, string> = {
  en: 'from the day you accept it',
};
const IN_SHORT: Record<LegalLanguage, string> = { en: 'In short' };
const VERSION_WORD: Record<LegalLanguage, string> = { en: 'Version' };

/**
 * A Settings value as one line of text: company details sit in the terms
 * header table, where a line break or a "|" would break the table (and the
 * markdown renderer escapes any HTML in it).
 */
function filled(value: string | null | undefined): string | null {
  const v = typeof value === 'string' ? value.replace(/\s*[\r\n]+\s*/g, ', ').replace(/\|/g, '/').replace(/\s+/g, ' ').trim() : '';
  return v ? v : null;
}

/** "Name, phone, email" of the Grievance Officer, or the "to be added" words. */
export function grievanceContact(company: LegalCompanyDetails, language: LegalLanguage = 'en'): string {
  const parts = [company.grievanceOfficerName, company.grievanceOfficerPhone, company.grievanceOfficerEmail].map(filled).filter(Boolean);
  return parts.length ? parts.join(', ') : NOT_YET[language];
}

/** 15 → "15", 22.5 → "22.5". */
function formatPercent(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** The {{names}} every legal text may use, filled from Settings. */
export function placeholderValues(numbers: LegalNumbers, company: LegalCompanyDetails, language: LegalLanguage): Record<string, string> {
  const money = (paise: number) => formatINR(paise);
  const fee = (salaryPaise: number) => calculatePlacementFee(salaryPaise, numbers.placementFeePercent);
  const fee10 = fee(1_000_000);
  const fee15 = fee(1_500_000);
  const gst10 = calculateGst(fee10, numbers.gstPercent);
  const gst15 = calculateGst(fee15, numbers.gstPercent);
  const penalty15 = Math.round((fee15 * numbers.noBypassPenaltyPercent) / 100);
  // Clause 10.8 example: ₹12,000 replaced at ₹14,000 — the fee percent on the difference.
  const upgrade = fee(1_400_000 - 1_200_000);
  return {
    'company.name': company.legalName,
    'company.cin': filled(company.cin) ?? NOT_YET[language],
    'company.office': filled(company.registeredOffice) ?? NOT_YET[language],
    'company.gstin': filled(company.gstin) ?? NOT_YET[language],
    'company.effective': EFFECTIVE[language],
    grievance: grievanceContact(company, language),
    fee: money(numbers.activationFeePaise),
    // Switch terms_two_part only (the normal texts never use these two): ₹99 now and the rest (₹400) when the job is finalised.
    ...(typeof numbers.firstPartPaise === 'number'
      ? { firstPart: money(numbers.firstPartPaise), secondPart: money(Math.max(0, numbers.activationFeePaise - numbers.firstPartPaise)) }
      : {}),
    seekerInterviews: String(numbers.appSeekerInterviews ?? 3),
    seekerPayHours: String(numbers.appSeekerPayHours ?? 24),
    fullPlanPeople: String(numbers.appFullPlanPeople ?? 3),
    freeRebookings: String(numbers.appFreeRebookings ?? 1),
    guaranteeDays: String(numbers.jobSeekerGuaranteeDays),
    offerReplyHours: String(numbers.offerReplyHours),
    maxHits: String(numbers.maxHits),
    linkHours: String(numbers.registrationLinkValidHours),
    payOnlyMinutes: String(numbers.paymentOnlyLinkMinutes),
    feePercent: String(numbers.placementFeePercent),
    gstPercent: String(numbers.gstPercent),
    // 1 Dec 2026: ", plus 18% GST", or nothing while GST is off (Laboura not GST-registered yet).
    gstWords: numbers.gstPercent > 0 ? `, plus ${numbers.gstPercent}% GST` : '',
    firstHireFee: money(numbers.firstHireFeePaise),
    firstHireRefundDays: String(numbers.firstHireRefundDays),
    firstHireTurnDowns: String(numbers.firstHireRefundTurnDowns),
    'ex20.total': money(fee(2_000_000) + calculateGst(fee(2_000_000), numbers.gstPercent)),
    'ex20.rest': money(Math.max(0, fee(2_000_000) + calculateGst(fee(2_000_000), numbers.gstPercent) - numbers.firstHireFeePaise)),
    paymentDueHours: String(numbers.placementPaymentDueHours),
    resultEscalateHours: String(numbers.interviewResultEscalateHours),
    windowDays: String(numbers.replacementWindowDays),
    maxReplacements: String(numbers.maxFreeReplacements),
    maxRejections: String(numbers.maxReplacementRejections),
    searchDays: String(numbers.replacementSearchDays),
    claimDays: String(numbers.claimReportDays),
    decisionHours: String(numbers.claimDecisionHours),
    noBypassMonths: String(numbers.noBypassMonths),
    penaltyPercent: String(numbers.noBypassPenaltyPercent),
    // 2 Dec 2026: the bypass charge as one percent of the first month's salary (15% with no penalty).
    bypassPercent: formatPercent((numbers.placementFeePercent * (100 + numbers.noBypassPenaltyPercent)) / 100),
    referralReward: money(numbers.referralPayoutPaise),
    coolingHours: String(numbers.payoutDetailsCoolingHours),
    'ex10.fee': money(fee10),
    'ex10.gst': money(gst10),
    'ex10.total': money(fee10 + gst10),
    'ex10.total3': money((fee10 + gst10) * 3),
    'ex15.fee': money(fee15),
    'ex15.gst': money(gst15),
    'ex15.total': money(fee15 + gst15),
    'ex15.penalty': money(penalty15),
    'ex15.bypass': money(fee15 + penalty15),
    'exUp.diff': money(upgrade),
  };
}

export function fillPlaceholders(text: string, values: Record<string, string>): string {
  return text.replace(/\{\{([a-zA-Z0-9.]+)\}\}/g, (match, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`Legal document placeholder {{${name}}} has no value`);
    return value;
  });
}

export interface RenderedLegalDocument {
  key: LegalDocumentKey;
  version: string;
  language: LegalLanguage;
  title: string;
  /** The "In short" lines, as inline HTML. */
  summary: string[];
  summaryHtml: string;
  /** The full text. */
  bodyHtml: string;
  /** The exact page shown: title, version, "In short" and the full text. Stored as the signed copy. */
  html: string;
  /** sha256 of `html`. */
  hash: string;
  /** Switch terms_two_part: the "Your payment" / "Your plan" box inside `html`, as plain lines. Absent otherwise. */
  box?: { title: string; lines: string[] };
}

/**
 * Switch terms_two_part (22 Dec 2026). `twoPart: false` or no variant: the text exactly as before. With `twoPart: true` the
 * two-part wording applies; `payment` (job seeker) or `plan` (business) also puts the "Your payment" / "Your plan" box in the text.
 */
export interface RenderVariant {
  twoPart: boolean;
  payment?: JobSeekerPaymentKind;
  plan?: BusinessPlanKey;
  /** Paid interviews in the app: the app's own wording (content/app-terms.en.ts). It goes before the two-part wording. */
  app?: boolean;
}

/** The plain words of a box line: markdown bold marks removed. */
function plainLine(line: string): string {
  return line.replace(/\*\*/g, '');
}

export function renderLegalDocument(
  key: LegalDocumentKey,
  language: LegalLanguage,
  numbers: LegalNumbers,
  company: LegalCompanyDetails,
  variant?: RenderVariant,
): RenderedLegalDocument {
  let source = legalDocumentSource(key, language);
  const twoPart = variant?.twoPart === true;
  let boxSource: PaymentBox | null = null;
  if (variant?.app && key === 'job_seeker_terms') source = applyChanges(source, JOB_SEEKER_APP_CHANGES);
  else if (variant?.app && key === 'business_agreement') source = applyChanges(source, BUSINESS_APP_CHANGES);
  else if (twoPart && key === 'job_seeker_terms') {
    source = jobSeekerTwoPartSource(source);
    if (variant?.payment) boxSource = jobSeekerPaymentBox(variant.payment);
  } else if (twoPart && key === 'business_agreement' && variant?.plan) {
    source = businessTwoPartSource(source, variant.plan);
    boxSource = businessPlanBox(variant.plan);
  }
  const values = placeholderValues(numbers, company, language);
  const box = boxSource ? { title: fillPlaceholders(boxSource.title, values), lines: boxSource.lines.map((line) => fillPlaceholders(line, values)) } : null;
  const boxHtml = box
    ? `<section class="lb-legal__payment"><h2>${renderInline(box.title)}</h2><ul>${box.lines.map((line) => `<li>${renderInline(line)}</li>`).join('')}</ul></section>`
    : '';
  const version = LEGAL_DOCUMENT_VERSIONS[key];
  const summary = source.summary.map((line) => renderInline(fillPlaceholders(line, values)));
  const summaryHtml = `<section class="lb-legal__short"><h2>${escapeHtml(IN_SHORT[language])}</h2><ul>${summary.map((line) => `<li>${line}</li>`).join('')}</ul></section>`;
  const bodyHtml = `<section class="lb-legal__full">${renderMarkdown(fillPlaceholders(source.body, values))}</section>`;
  const title = fillPlaceholders(source.title, values);
  const html =
    `<article class="lb-legal" lang="${language}" data-document="${key}" data-template-version="${version}">` +
    `<header><h1>${escapeHtml(company.legalName)} — ${escapeHtml(title)}</h1><p class="lb-legal__version">${escapeHtml(VERSION_WORD[language])} ${escapeHtml(version)}</p></header>` +
    summaryHtml +
    boxHtml +
    bodyHtml +
    '</article>';
  return {
    key,
    version,
    language,
    title,
    summary,
    summaryHtml,
    bodyHtml,
    html,
    hash: hashLegalText(html),
    ...(box ? { box: { title: plainLine(box.title), lines: box.lines.map(plainLine) } } : {}),
  };
}

export function hashLegalText(html: string): string {
  return createHash('sha256').update(html, 'utf8').digest('hex');
}

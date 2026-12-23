import { escapeHtml } from '../legal/legal-markdown';
import { LEGAL_DOCUMENT_VERSIONS } from '../legal/legal-documents';
import { proofLabel } from '../../common/number-proof/proof-methods';

/**
 * The Business Hiring Agreement (S1, Master Guide rev 176): the FULL v1.1 text
 * in English (rev 193) lives in src/modules/legal/content and is
 * rendered by LegalDocumentService ("In short" + the full text). The link
 * freezes the fee and no-bypass numbers of the day it was sent; the signed
 * copy is that exact text plus the system's acceptance record.
 */
export const BUSINESS_AGREEMENT_VERSION = LEGAL_DOCUMENT_VERSIONS.business_agreement;

export type AgreementLanguage = 'en';

export interface AgreementTermsNumbers {
  noBypassMonths: number;
  noBypassPenaltyPercent: number;
  feePercent: number;
  gstPercent: number;
}

export interface AgreementAcceptanceRecord {
  businessName: string;
  businessCode: string;
  signedName: string;
  signedRole: string;
  maskedPhone: string;
  /** The code request's id; null when no code was typed (NO_CODE_PROOF), and then `proofMethod` says how the number was proved. */
  otpRequestId: string | null;
  proofMethod?: string | null;
  signedAtIst: string;
  version: string;
  language: AgreementLanguage;
  ticks: string[];
  onboardedBy: string | null;
  billingEmail: string | null;
  /** Switch terms_two_part: the plan the "Your plan" section of the signed text was built from. Absent: no row. */
  planLabel?: string | null;
}

/** Switch terms_two_part: the plan, in the words of the acceptance record. */
export const PLAN_RECORD_LABELS: Record<string, string> = {
  starter: 'Starter plan (first-hire payment now)',
  guarantee: 'Percentage fee with the guarantee (first-hire payment credited)',
  full_at_selection: 'Percentage fee at selection (nothing when signing)',
};

const RECORD_LABELS: Record<AgreementLanguage, Record<string, string>> = {
  en: {
    title: 'Acceptance record (filled in by the system)', business: 'Business', code: 'Laboura ID (BZ-)', branches: 'Branches covered', all: 'All branches',
    name: 'Contact person name', role: 'Role', mobile: 'Verified mobile', mobileProved: 'Mobile number', otp: 'OTP reference', proof: 'How the number was proved', at: 'Date and time (IST)', version: 'Agreement version',
    language: 'Language', plan: 'Plan in the text above', ticks: 'Ticks', onboarded: 'Onboarded by (field agent staff code)', billing: 'Billing email (copy sent to)',
  },
};

/**
 * The stored signed copy: the exact terms the owner saw (termsHtml, whose
 * hash was frozen on the link) followed by the acceptance record. Nothing in
 * the terms is changed.
 */
export function renderSignedAgreementDocument(termsHtml: string, record?: AgreementAcceptanceRecord): string {
  if (!record) return termsHtml;
  const l = RECORD_LABELS[record.language] ?? RECORD_LABELS.en;
  const rows: [string, string][] = [
    [l.business, record.businessName],
    [l.code, record.businessCode],
    [l.branches, l.all],
    [l.name, record.signedName],
    [l.role, record.signedRole],
    // With no code typed the copy never says OTP or "verified": it says how the number was proved, in the honest words.
    ...(record.otpRequestId
      ? ([[l.mobile, record.maskedPhone], [l.otp, record.otpRequestId]] as [string, string][])
      : ([[l.mobileProved, record.maskedPhone], [l.proof, proofLabel(record.proofMethod)]] as [string, string][])),
    [l.at, record.signedAtIst],
    [l.version, record.version],
    [l.language, record.language],
    ...(record.planLabel ? ([[l.plan, record.planLabel]] as [string, string][]) : []),
    [l.ticks, record.ticks.join(' · ')],
    [l.onboarded, record.onboardedBy ?? '—'],
    [l.billing, record.billingEmail ?? '—'],
  ];
  const table = rows.map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`).join('');
  return `<!doctype html><html lang="${record.language}"><head><meta charset="utf-8"><title>${escapeHtml(record.businessName)}</title></head><body>${termsHtml}<section class="lb-legal__record"><h2>${escapeHtml(l.title)}</h2><table><tbody>${table}</tbody></table></section></body></html>`;
}

export function maskAgreementPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `******${digits.slice(-4)}`;
}

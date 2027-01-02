import { BadRequestException } from '@nestjs/common';

/**
 * Payment proof (owner, 27 Dec 2026, money build 1). The pure rules: what a typed proof may hold, and which
 * 12-digit numbers in a WhatsApp message may be taken as a UPI transaction number. No database here.
 */

/** Who recorded the proof (chat_photo: read from a photo in the chat, owner, 29 Dec 2026). */
export const PROOF_SOURCES = ['agent_form', 'chat_text', 'pay_page', 'customer_app', 'chat_photo'] as const;
export type ProofSource = (typeof PROOF_SOURCES)[number];

/** The people a proof can be about. */
export const PROOF_SUBJECT_TYPES = ['job_seeker', 'business'] as const;
export type ProofSubjectType = (typeof PROOF_SUBJECT_TYPES)[number];

/** A UPI transaction number (UTR / RRN) is exactly 12 digits. */
export const UPI_UTR_12 = /^\d{12}$/;

/** At most this many proofs for one person: a hint list never grows without end. */
export const MAX_PROOFS_PER_PERSON = 20;

/** An amount typed by an agent: more than 0 and at most ₹1,00,000 (in paise). */
export const MAX_PROOF_AMOUNT_PAISE = 1_00_000_00;

export interface ProofInput {
  utr: string | null;
  utrLast4: string | null;
  payerNameShown: string | null;
  amountPaise: number | null;
  paidAtShown: Date | null;
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * What an agent, Team Lead, the CEO or Finance typed in the "Payment proof" form. The 12 digits or the last 4 are
 * needed (a proof with neither can join nothing). Spaces inside a typed number are ignored. Anything else wrong is a
 * 400 with a sentence the person can act on.
 */
export function parseProofInput(body: Record<string, unknown> | null | undefined, now: Date = new Date()): ProofInput {
  const b = body ?? {};
  const utrText = text(b.utr).replace(/\s+/g, '');
  const last4Text = text(b.utrLast4).replace(/\s+/g, '');
  if (!utrText && !last4Text) {
    throw new BadRequestException('Type the 12 digits of the UPI transaction number, or the last 4 digits if that is all you can read.');
  }
  if (utrText && !UPI_UTR_12.test(utrText)) {
    throw new BadRequestException('A UPI transaction number has exactly 12 digits. Check the screenshot, or type only the last 4 digits.');
  }
  if (last4Text && !/^\d{4}$/.test(last4Text)) {
    throw new BadRequestException('The last digits must be exactly 4 numbers.');
  }
  const utr = utrText || null;
  // With all 12 digits the last 4 are known: they are never typed twice.
  const utrLast4 = utr ? utr.slice(-4) : last4Text || null;

  const name = text(b.payerNameShown).replace(/\s+/g, ' ');
  if (name.length > 80) throw new BadRequestException('The name shown on the payer\'s app is too long (at most 80 letters).');

  let amountPaise: number | null = null;
  if (b.amountPaise !== undefined && b.amountPaise !== null && b.amountPaise !== '') {
    const n = typeof b.amountPaise === 'string' ? Number(b.amountPaise) : b.amountPaise;
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n <= 0 || n > MAX_PROOF_AMOUNT_PAISE) {
      throw new BadRequestException('The amount must be more than ₹0 and at most ₹1,00,000.');
    }
    amountPaise = n;
  }

  let paidAtShown: Date | null = null;
  if (b.paidAtShown !== undefined && b.paidAtShown !== null && b.paidAtShown !== '') {
    const when = typeof b.paidAtShown === 'string' || typeof b.paidAtShown === 'number' ? new Date(b.paidAtShown) : new Date(Number.NaN);
    if (Number.isNaN(when.getTime())) throw new BadRequestException('The time shown on the screenshot is not a valid date and time.');
    if (when.getTime() > now.getTime() + 24 * 3_600_000) throw new BadRequestException('The time shown on the screenshot cannot be in the future.');
    if (when.getTime() < now.getTime() - 400 * 24 * 3_600_000) throw new BadRequestException('The time shown on the screenshot is more than a year old. Check it.');
    paidAtShown = when;
  }

  return { utr, utrLast4, payerNameShown: name || null, amountPaise, paidAtShown };
}

/** Someone's Aadhaar number is also 12 digits: a message that talks about it is never read for a UTR. */
const ID_WORDS = /aadhaar|aadhar|adhar|adhaar|आधार|ಆಧಾರ್|uidai|pan card|voter/i;

/** 91 and a 10-digit mobile number (6 to 9 first): a phone number with the country code, never a UTR. */
const PHONE_WITH_91 = /^91[6-9]\d{9}$/;

/**
 * The UPI transaction numbers a person typed in a WhatsApp message. Only a run of exactly 12 digits counts (a longer
 * run is a card or account number, a shorter one is an amount or a phone number). A phone number with 91 in front is
 * skipped; so is a message that mentions an ID card. Distinct numbers, in order.
 */
export function utrsInChatText(body: string | null | undefined): string[] {
  const textBody = body ?? '';
  if (!textBody || ID_WORDS.test(textBody)) return [];
  const found: string[] = [];
  for (const m of textBody.matchAll(/(?<!\d)\d{12}(?!\d)/g)) {
    if (PHONE_WITH_91.test(m[0])) continue;
    if (!found.includes(m[0])) found.push(m[0]);
  }
  return found;
}

/** The last 4 digits, the only part of a UTR the audit log and the messages to staff keep. */
export const last4Of = (utr: string): string => utr.slice(-4);

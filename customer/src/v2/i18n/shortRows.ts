import { htmlToText } from '@/lib/html';
import type { PicName } from '../pictures';
import { LEGAL_LINES } from './lines/legal';
import { lineValues, valueWords } from './reading';

/**
 * The short picture rows above an agreed text (PLAN-CONSENT 2.2). A guide only, and only while the server's own "In short"
 * matches word for word: every server line must be covered by a row, and every row's lines must be there. Else the screen
 * shows the server's own list. No number is typed here: each comes out of the server's line.
 */
export type ShortKind = 'job_seeker_terms' | 'business_agreement' | 'referral_terms';

export interface ShortRow {
  pic: PicName;
  head: string;
  line: string;
  /** The server lines this row stands for, by their first words. A value name met twice gets "2" the second time. */
  from: readonly string[];
}

const ROWS: Record<ShortKind, { rows: readonly ShortRow[]; covered: readonly string[] }> = {
  job_seeker_terms: {
    rows: [
      { pic: 'rupee', head: 'Joining is free', line: 'You pay {fee} once, only when an interview is ready. Up to {interviews} interviews.', from: ['Registering, looking'] },
      { pic: 'shop', head: 'Laboura is not your employer', line: 'The business that hires you pays your salary.', from: ['Registering, looking'] },
      { pic: 'receipt', head: 'Money back', line: 'Go to your interviews. Not selected in {days} days? Ask for the full {fee} back.', from: ['Our promise:'] },
      { pic: 'done', head: 'You choose', line: 'Saying no in the app is not a miss.', from: ['You choose which'] },
      { pic: 'warning', head: 'When the refund ends', line: 'You miss a booked interview, find a job yourself, stop wanting a job, or join that business without Laboura.', from: ['Your refund ends'] },
      { pic: 'pause', head: '{hits} misses close your profile', line: 'Not picking up our calls, or not going to an interview. Saying no on a team call counts too.', from: ['{hits} '] },
      { pic: 'idcard', head: 'Calls and ID', line: 'Calls are recorded. Businesses never see your number. We never keep your full Aadhaar number. A forged ID gets no refund.', from: ['Your ID is checked before', 'All calls go through', 'We check your ID using'] },
    ],
    covered: ['You give six'],
  },
  business_agreement: {
    rows: [
      { pic: 'shop', head: 'You are the employer', line: 'Laboura only introduces people. It cannot promise that anyone will come, join or stay.', from: ['Laboura introduces job seekers to you'] },
      { pic: 'gift', head: 'Free to start', line: 'Signing up, posting jobs and looking at people cost nothing.', from: ['Signing, posting jobs'] },
      { pic: 'rupee', head: 'Two ways to pay', line: 'One interview: {fee}{gst}. With replacement: {percent}% of one month’s pay{gst2}, up to {people} people.', from: ['One interview:'] },
      { pic: 'calendar', head: 'Pay before the interview', line: 'Person does not come? One more interview is free. None arranged? Ask for your money back.', from: ['Both plans are paid'] },
      { pic: 'team', head: 'Worker left?', line: 'With the {percent}% plan: up to {times} free replacements in {days} days. Tell us within {days2} days.', from: ['With the {percent}% fee', 'Report a worker'] },
      { pic: 'warning', head: 'No hiring behind our back', line: 'For {months} months. Else you owe {percent}% of one month’s pay{gst}.', from: ['No bypass:'] },
      { pic: 'phone', head: 'Calls and privacy', line: 'Calls are recorded. Keep people’s details private.', from: ["Candidates' phone", "Keep candidates'"] },
    ],
    covered: [],
  },
  referral_terms: {
    rows: [
      { pic: 'gift', head: 'You earn {reward}', line: 'When your person joins a job. Not when they only register or pay.', from: ['You earn {reward}'] },
      { pic: 'pause', head: 'Not for these', line: 'Nothing for a business. Never for yourself.', from: ['There is no payment yet'] },
      { pic: 'bank', head: 'How you are paid', line: 'By UPI or bank, only to an account in your own name.', from: ['The {reward} is queued'] },
      { pic: 'clock', head: 'Changing pay details', line: 'A code, then a {hours}-hour wait.', from: ['Changing your payout'] },
      { pic: 'document', head: 'Tax', line: 'TDS may be cut. We may ask for your PAN.', from: ['TDS may'] },
      { pic: 'warning', head: 'Never take money', line: 'Never promise a job. You are not Laboura staff.', from: ['You are not a Laboura'] },
      { pic: 'idcard', head: 'Calls and ID', line: 'Calls are recorded. We check your ID and take a selfie.', from: ['Calls with Laboura are recorded. We'] },
    ],
    covered: [],
  },
};

const keyOf = (start: string): string => LEGAL_LINES.find(([en]) => en.startsWith(start))?.[0] ?? start;

export interface FilledRow {
  pic: PicName;
  head: string;
  line: string;
  values: Record<string, string>;
}

/** The rows with their numbers, or null when the server's "In short" is not the one the rows were written for. */
export function shortRows(kind: ShortKind, summaryHtml: string | null | undefined): FilledRow[] | null {
  const items = [...(summaryHtml ?? '').matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => htmlToText(m[1]!));
  const { rows, covered } = ROWS[kind];
  const known = [...new Set([...rows.flatMap((row) => row.from), ...covered])].map(keyOf);
  if (items.length === 0 || !items.every((item) => known.some((key) => lineValues(key, item) !== null))) return null;
  const filled = rows.map((row): FilledRow | null => {
    const values: Record<string, string> = {};
    for (const key of row.from.map(keyOf)) {
      const found = items.map((item) => lineValues(key, item)).find((v) => v !== null);
      if (!found) return null;
      for (const [name, value] of Object.entries(found)) values[name in values ? `${name}2` : name] = valueWords(value);
    }
    return { pic: row.pic, head: row.head, line: row.line, values };
  });
  return filled.every((row): row is FilledRow => row !== null) ? filled : null;
}

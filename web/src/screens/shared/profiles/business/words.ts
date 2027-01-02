import { formatINR } from '../../../../lib/format/money';
import type { BusinessProfile, DoNow, NowLine, ProfileVacancy, StepState } from './api';
export { dayMonth, fullDate, humanize, when } from '../job-seeker/words';

export const DOT_WORDS: Record<BusinessProfile['header']['chips'][number]['key'], string> = {
  agreement: 'Agreement',
  first_fee: 'First payment',
  vacancies_confirmed: 'Vacancies confirmed',
  interview: 'Interview',
  selected: 'Selected',
  fee_paid: 'Fee paid',
  joined: 'Joined',
};
export const DOT_TONE: Record<StepState, string> = { done: 'g', waiting: 'a', blocked: 'r', none: 'gy' };

const people = (n: number | null) => `${n ?? 0} ${n === 1 ? 'person' : 'people'}`;

export function nowText(n: NowLine): string {
  const trade = n.trade ? ` for ${n.trade}` : '';
  const words: Record<string, string> = {
    on_hold: 'On hold',
    paid_no_vacancy: 'Paid · no vacancy yet',
    paid_not_signed: 'Paid · agreement not signed',
    agreement_not_signed: 'Agreement not signed',
    vacancy_not_confirmed: `Vacancy not confirmed${trade}`,
    no_vacancy: 'No vacancy yet',
    link499_not_paid: 'First payment link sent · not paid',
    link499_not_sent: 'First payment link not sent',
    find_people: `Find people${trade}`,
    ask_to_pay: `Ask ${people(n.count)} to pay${trade}`,
    book_interviews: `Book interviews${trade}`,
    interviews_running: `${n.count ?? 0} interview${n.count === 1 ? '' : 's'} booked`,
    all_filled: 'All filled',
  };
  return words[n.code] ?? n.code;
}

export function doNowText(d: DoNow): string {
  const trade = d.trade ?? 'this work';
  switch (d.code) {
    case 'reply_to_chat':
      return `Reply to ${d.count ?? 1} WhatsApp chat${d.count === 1 ? '' : 's'}`;
    case 'resend_agreement':
      return d.count ? 'Resend the agreement link' : 'Send the agreement link';
    case 'add_vacancy':
      return 'Add a vacancy';
    case 'confirm_vacancy':
      return `Get the owner to confirm ${trade}`;
    case 'send_first_fee':
      return 'Send the first payment link';
    case 'resend_first_fee':
      return 'Resend the first payment link';
    case 'find_people':
      return `No ${trade} in our pool · find some`;
    case 'ask_to_pay':
      return `Ask ${people(d.count)} for ${trade} to pay`;
    case 'book_interviews':
      return `Book interviews for ${trade}${d.by ? ` before ${d.by}` : ''}`;
    case 'assign_account_agent':
      return 'Give this business an account agent';
  }
}

export const PLAN_WORDS: Record<BusinessProfile['plan']['plan'], string> = {
  starter: 'First person on a flat fee, then a percentage for each next person',
  guarantee: 'Percentage with the guarantee',
  full_at_selection: 'Percentage at selection',
};

export const VACANCY_STATE: Record<ProfileVacancy['state'], { text: string; tone: string }> = {
  ready: { text: 'Ready', tone: 'a' },
  agreement_not_signed: { text: 'Agreement not signed', tone: 'r' },
  owner_not_confirmed: { text: 'Owner not confirmed', tone: 'r' },
  waiting_check: { text: 'Waiting for check', tone: 'a' },
  on_hold: { text: 'On hold', tone: 'r' },
  filled: { text: 'Filled', tone: 'g' },
};

export const BLOCKER_WORDS: Record<string, string> = {
  paused: 'No interviews: the business is paused',
  not_verified: 'No interviews: the business is not verified',
  suspended: 'No interviews: the business is suspended',
  first_hire_unpaid: 'No interviews: the first payment is not received',
};

/** A salary range; a vacancy's pay is not money Laboura received, so every role that sees this page reads it. */
export function salary(min: number | null, max: number | null, period: string | null): string {
  if (min === null && max === null) return 'pay not saved';
  const range = min !== null && max !== null ? `${formatINR(min)}–${formatINR(max).replace('₹', '')}` : formatINR((min ?? max) as number);
  return `${range} a ${period === 'daily' ? 'day' : 'month'}`;
}

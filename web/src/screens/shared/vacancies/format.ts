import type { StatusTone } from '../../../components/Badge';
import type { CanBook, VacancyRow, VacancyStep } from './types';

/** "Can we book?": only `can_book_now` may be booked today. */
export const CAN_BOOK: Record<CanBook, { label: string; tone: StatusTone }> = {
  can_book_now: { label: 'Can book now', tone: 'good' },
  after_499: { label: 'After ₹499', tone: 'warn' },
  after_signing: { label: 'After he signs', tone: 'crit' },
  after_owner_confirms: { label: 'After owner confirms', tone: 'crit' },
  draft: { label: 'After the form is finished', tone: 'crit' },
  business_stopped: { label: 'Business paused', tone: 'crit' },
};

/** The first thing missing on a job (the server's `step`), in the order the CEO's "What to do" tile lists it. */
export const STEPS: ReadonlyArray<{ step: VacancyStep; todo: string; short: string; action: string; tone: StatusTone }> = [
  { step: 'not_signed', todo: 'Owner must sign the agreement', short: 'Agreement not signed', action: 'Send agreement link', tone: 'crit' },
  { step: 'fee_needed', todo: 'Owner must pay the ₹499 before an interview', short: 'Signed · ₹499 needed', action: 'Send ₹499 link', tone: 'warn' },
  { step: 'owner_not_confirmed', todo: 'Owner must confirm the job details', short: 'Owner not confirmed', action: 'Send confirm link', tone: 'crit' },
  { step: 'draft', todo: 'Agent must finish saving the job', short: 'Draft not finished', action: 'Finish form', tone: 'crit' },
  { step: 'business_stopped', todo: 'Business is paused, suspended or rejected', short: 'Business paused', action: 'Open business', tone: 'crit' },
  { step: 'nobody_of_ours', todo: 'Field team must find people of this work', short: 'Ready · nobody of ours', action: 'Open vacancy', tone: 'warn' },
  { step: 'call_people', todo: 'Call our people and fix interviews', short: 'Ready · call our people', action: 'Open in Matches', tone: 'good' },
];
export const stepInfo = (step: VacancyStep) => STEPS.find((s) => s.step === step)!;

const k = (paise: number) => (paise % 100_000 === 0 ? `${paise / 100_000}k` : `${(paise / 100_000).toFixed(1)}k`);

/** "₹15k–18k" (a month), "₹700/day"; "—" when no pay is saved. */
export function payShort(min: number | null, max: number | null, period: string | null = null): string {
  const low = min ?? max;
  const high = max ?? min;
  if (low === null || high === null) return '—';
  if (period === 'daily') return `₹${low / 100}${high === low ? '' : `–${high / 100}`}/day`;
  return low === high ? `₹${k(low)}` : `₹${k(low)}–${k(high)}`;
}

export function distanceText(row: Pick<VacancyRow, 'distanceKm' | 'distanceApprox'>): string {
  if (row.distanceKm === null) return '—';
  return `${row.distanceApprox ? 'about ' : ''}${row.distanceKm} km`;
}

export const peopleLeft = (r: Pick<VacancyRow, 'headcount' | 'filled'>) => Math.max(0, r.headcount - r.filled);
export const peopleText = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
export const jobsText = (n: number) => `${n} ${n === 1 ? 'job' : 'jobs'}`;

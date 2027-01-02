import type { AppNote, SuitableJob, SuitablePerson } from '@/api/interest';
import type { Match } from '@/api/meetings';
import { rupees } from '@/lib/money';
import { t } from '../i18n';
import { clock, day } from '../i18n/format';

/** Plain words for what the server sent, already in the person's language. Null when it sent nothing. */

/** "₹499", and "₹588.82" when the server's amount has paise, so it is the same as in the bank. */
export const amount = (paise: number): string => (paise % 100 === 0 ? rupees(paise) : `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

/** "pf_esi" → "Pf esi": a value this app has no words for, made readable. */
const tidy = (value: string): string => {
  const text = value.replace(/_/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** "₹18,000 to ₹22,000 a month". */
export function payWords(v: { salaryMinPaise?: number | null; salaryMaxPaise?: number | null; salaryPeriod?: string | null }): string | null {
  const low = v.salaryMinPaise || v.salaryMaxPaise;
  const high = v.salaryMaxPaise || v.salaryMinPaise;
  if (!low || !high) return null;
  const daily = v.salaryPeriod === 'daily';
  if (low === high) return t(daily ? '{amount} a day' : '{amount} a month', { amount: rupees(low) });
  return t(daily ? '{from} to {to} a day' : '{from} to {to} a month', { from: rupees(low), to: rupees(high) });
}

const SHIFTS: Readonly<Record<string, string>> = { day: 'Day shift', night: 'Night shift', rotational: 'Changing shifts', any: 'Any shift' };
export const shiftWords = (shift: string | null | undefined): string | null => (shift ? t(SHIFTS[shift] ?? tidy(shift)) : null);

/** "09:00-18:00" → "9:00 AM to 6:00 PM"; any other wording stays as it was sent. */
export function hoursWords(hours: string | null | undefined): string | null {
  if (!hours) return null;
  const m = /^(\d{2}:\d{2})\s*(?:-|–|to)\s*(\d{2}:\d{2})$/i.exec(hours);
  return m?.[1] && m[2] ? t('{from} to {to}', { from: clock(m[1]), to: clock(m[2]) }) : hours;
}

const EXTRAS: Readonly<Record<string, string>> = { food: 'Food', accommodation: 'Place to stay', transport: 'Transport', uniform: 'Uniform', overtime: 'Overtime', incentives: 'Incentives', pf_esi: 'PF and ESI' };
export const extraWords = (extra: string): string => t(EXTRAS[extra] ?? tidy(extra));

export function kmWords(km: number | null | undefined): string | null {
  if (km === null || km === undefined) return null;
  return km < 1 ? t('Less than 1 km away') : t('{n} km away', { n: Math.round(km * 10) / 10 });
}

export function yearsWords(years: number | null | undefined): string | null {
  if (years === null || years === undefined) return null;
  return years === 0 ? t('New to this work') : t(years === 1 ? '1 year of work' : '{n} years of work', { n: years });
}

/** "Cook · Tandoor": the work, and the job's own name when it has one. */
export const jobTitle = (job: Pick<SuitableJob, 'trade' | 'roleTitle'> | Match['job']): string => [job.trade ? t(job.trade) : null, job.roleTitle && job.roleTitle !== job.trade ? job.roleTitle : null].filter(Boolean).join(' · ') || t('Job');

/** "Asha, 27": the first name only, as the server sends it before an interview is fixed. */
export const personTitle = (p: Pick<SuitablePerson, 'firstName' | 'age'>): string => [p.firstName || t('A person'), p.age].filter((x) => x !== null && x !== undefined).join(', ');

/** What does not fit, one short sentence for each. `side`: who reads it. */
export function noteWords(note: AppNote, side: 'job_seeker' | 'business'): string {
  switch (note.code) {
    case 'distance':
      return side === 'job_seeker' ? t('{km} km away. You said up to {limit} km.', { km: note.distanceKm, limit: note.limitKm }) : t('Lives {km} km away. Wanted up to {limit} km.', { km: note.distanceKm, limit: note.limitKm });
    case 'pay':
      return side === 'job_seeker' ? t('Pays up to {pay}. You asked for {wanted}.', { pay: rupees(note.payUpToPaise), wanted: rupees(note.wantedPaise) }) : t('Asks for {wanted}. You pay up to {pay}.', { pay: rupees(note.payUpToPaise), wanted: rupees(note.wantedPaise) });
    case 'shift':
      return side === 'job_seeker' ? t('The shift is different: {shift}', { shift: shiftWords(note.shift) ?? '' }) : t('Wants another shift: {shift}', { shift: shiftWords(note.shift) ?? '' });
    case 'start':
      return t('Can start from {day}', { day: day(`${note.date}T06:00:00Z`) });
  }
}

/**
 * How much of five things fits: work, distance, pay, shift, first day (the data notice, 20 points each). The server's own number
 * when it sends one. Null when a detail is missing (not a full fit and nothing named): then no number is shown.
 */
export function matchPercent(p: { fits?: boolean; notes?: readonly AppNote[]; matchPercent?: number | null }): number | null {
  if (typeof p.matchPercent === 'number') return p.matchPercent;
  const off = p.notes?.length ?? 0;
  if (p.fits) return 100;
  return off > 0 ? Math.max(20, 100 - 20 * off) : null;
}

/** Google Maps directions to a place the server named; null without one. */
export function directionsUrl(p: { latitude: number | null; longitude: number | null; address?: string | null }): string | null {
  if (p.latitude !== null && p.longitude !== null) return `https://www.google.com/maps/dir/?api=1&destination=${p.latitude},${p.longitude}`;
  return p.address ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.address)}` : null;
}

import { formatINR } from '../../../lib/format/money';
import { formatTimeIST, formatDayMonthIST, istDateKey } from '../../../lib/format/date';
import type { DeskPerson, FitLabel, PersonFit, WaitingPerson, WorkVacancyInfo } from './types';

/** Words for one person on one job. Pure functions, so every badge, hint and order is tested without a screen. */
export type Tone = 'g' | 'a' | 'r' | 'gy' | 'bl';

export const FIT_TAG: Record<FitLabel, { text: string; tone: Tone }> = {
  full: { text: 'Full match', tone: 'g' },
  close: { text: 'Close match', tone: 'a' },
  weak: { text: 'Weak', tone: 'gy' },
};

export interface Line { text: string; tone: Tone }

export function distanceLine(f: Pick<PersonFit, 'distanceKm' | 'withinTravel' | 'kmOverLimit' | 'fromArea'>, travelKm: number | null): Line {
  if (f.distanceKm === null) return { text: 'distance not known', tone: 'gy' };
  // A work place is an area centre: "about", and the place is named (the same words as the Matches tab).
  const km = f.fromArea ? `${f.distanceKm < 0.5 ? 'under 1' : `about ${Math.round(f.distanceKm)}`} km from ${f.fromArea} (work place)` : `${f.distanceKm} km`;
  if (f.withinTravel !== false) return { text: `✓ ${km}`, tone: f.withinTravel ? 'g' : 'gy' };
  // Each place has its own limit, so it is worked out from the server's figures; the home km is only the fallback.
  const limit = f.kmOverLimit > 0 ? Math.round((f.distanceKm - f.kmOverLimit) * 10) / 10 : travelKm;
  if (limit === null) return { text: `✓ ${km}`, tone: 'gy' };
  return f.kmOverLimit <= 5
    ? { text: `${km} · ${f.kmOverLimit} km more than the ${limit} km limit`, tone: 'a' }
    : { text: `✗ ${km} · goes ${limit} km`, tone: 'r' };
}

const range = (min: number | null, max: number | null) =>
  min === null ? null : max !== null && max !== min ? `${formatINR(min)}–${formatINR(max)}` : formatINR(min);

/** A Manager sees words only (no rupee figure). */
export function payLine(f: Pick<PersonFit, 'salaryMinPaise' | 'salaryMaxPaise' | 'payGapPaise'>, showPay: boolean): Line {
  if (f.salaryMinPaise === null) return { text: 'pay not set', tone: 'gy' };
  if (f.payGapPaise === 0) return { text: showPay ? `✓ pays ${range(f.salaryMinPaise, f.salaryMaxPaise)}` : '✓ pay fits', tone: 'g' };
  const tone: Tone = f.payGapPaise <= 200_000 ? 'a' : 'r';
  if (!showPay) return { text: 'asks more than it pays', tone };
  const top = f.salaryMaxPaise ?? f.salaryMinPaise;
  return { text: `${tone === 'r' ? '✗ ' : ''}pays up to ${formatINR(top)} · asks ${formatINR(f.payGapPaise)} more`, tone };
}

/** The gaps shown on the booking form when both said yes. A Manager sees no rupee figure. */
export function gapWarnings(gap: WaitingPerson['gap'], showPay: boolean): string[] {
  if (!gap) return [];
  const out: string[] = [];
  if (gap.distanceUnknown === 'place') out.push('distance not known — check the address on the call');
  if (gap.distanceUnknown === 'limit') out.push('how far they travel is not known — ask on the call');
  if (gap.payNotSet) out.push('pay not set');
  if (gap.kmOverLimit > 0) out.push(`${gap.kmOverLimit} km more than the ${gap.limitKm} km limit`);
  if (gap.payGapPaise > 0) out.push(showPay ? `pays ${formatINR(gap.payGapPaise)} less than asked` : 'pays less than asked');
  return out;
}

export const vacancyPay = (v: Pick<WorkVacancyInfo, 'salaryMinPaise' | 'salaryMaxPaise'>) => range(v.salaryMinPaise, v.salaryMaxPaise);
export const personPay = (min: number, max: number) => range(min, max) ?? '';

export interface Badge { key: string; text: string; tone: Tone; hint?: string }

export function businessBadges(v: Pick<WorkVacancyInfo, 'signed' | 'paid499' | 'planKey' | 'confirmed'> & { fit?: number; fullMatches?: number }, showPay: boolean): Badge[] {
  const out: Badge[] = [];
  out.push(v.signed
    ? { key: 'signed', text: 'Signed', tone: 'g' }
    : { key: 'not_signed', text: 'Not signed', tone: 'r', hint: '“Please open the link we send and sign the agreement. It takes two minutes.”' });
  if (v.planKey === 'full_at_selection') {
    out.push({ key: 'plan15', text: '15% at selection', tone: 'bl', hint: '“You pay nothing now. The fee is paid only when you select someone.”' });
  } else if (v.paid499) {
    out.push({ key: 'paid499', text: showPay ? '₹499 paid' : 'First-hire fee paid', tone: 'g' });
  } else {
    out.push({ key: 'unpaid499', text: showPay ? '₹499 not paid' : 'First-hire fee not paid', tone: 'a', hint: showPay ? '“The ₹499 covers your first hire. I will send the link now.”' : undefined });
  }
  if (!v.confirmed) out.push({ key: 'not_confirmed', text: 'Owner not confirmed', tone: 'a', hint: '“Is this job still open? What are the pay and timings?”' });
  if (v.fit !== undefined && v.fit === 0) out.push({ key: 'nobody', text: 'Nobody of ours', tone: 'r' });
  else if (v.fullMatches) out.push({ key: 'full', text: `${v.fullMatches} full ${v.fullMatches === 1 ? 'match' : 'matches'}`, tone: 'g' });
  return out;
}

export function personBadges(p: DeskPerson, showPay: boolean, now: Date, refundDaysLeft?: number): Badge[] {
  const out: Badge[] = [];
  if (p.consent === 'not_done') {
    out.push({ key: 'consent', text: 'Consent not done — call to finish it', tone: 'r', hint: '“Please open the link we sent and tick the permissions — it takes one minute.”' });
  } else if (p.consent === 'withdrawn') {
    out.push({ key: 'consent_withdrawn', text: 'Call recording not allowed by them — no calls', tone: 'r' });
  }
  if (!p.paid99) {
    out.push({ key: 'unpaid99', text: showPay ? '₹99 not paid' : 'Fee not paid', tone: 'a', hint: showPay && (p.consent ?? 'done') === 'done' ? '“₹99 starts your job search and holds your interview place. ₹400 only after you get the job.”' : undefined });
  } else {
    out.push({ key: 'paid99', text: `${showPay ? 'Paid ₹99' : 'Fee paid'}${refundDaysLeft !== undefined ? ` · ${refundDaysLeft} days left` : ''}`, tone: 'g' });
  }
  if (p.hits) {
    const at = formatDayMonthIST(p.hits.latest.at);
    const what = p.hits.latest.reason === 'interview_no_show' ? 'No-show' : p.hits.latest.reason === 'offer_declined' ? 'Declined' : p.hits.latest.reason === 'no_pickup' ? 'No pick-up' : 'No reply';
    out.push({ key: 'hit', text: `Hit ${p.hits.count} of ${p.hits.of} · ${what} ${at}${p.hits.latest.business ? ` · ${p.hits.latest.business}` : ''}`, tone: 'r', hint: '“If you cannot go to an interview, tell us before the time.”' });
  }
  if (p.call.state === 'call_back_due') out.push({ key: 'call_back', text: `Call back due${p.call.callBackAt ? ` ${formatTimeIST(p.call.callBackAt)}` : ''}`, tone: 'bl', hint: '“You asked me to call back.”' });
  else if (p.call.state === 'tried') out.push({ key: 'tried', text: `Called ${p.call.tries}× · no answer`, tone: 'gy' });
  else if (p.call.state === 'never_called') out.push({ key: 'never', text: 'Never called for a job', tone: 'gy' });
  if (p.call.calledToday && p.call.lastAt && istDateKey(new Date(p.call.lastAt)) === istDateKey(now)) {
    out.push({ key: 'today', text: `Called today ${formatTimeIST(p.call.lastAt)}${p.call.by ? ` by ${p.call.by}` : ''}`, tone: 'gy' });
  }
  if (p.interview) out.push({ key: 'interview', text: `Interview booked · ${formatDayMonthIST(p.interview.startsAt)} ${formatTimeIST(p.interview.startsAt)} · ${p.interview.business}`, tone: 'bl' });
  if (p.fits.length > 0 && p.fits.every((f) => f.related)) out.push({ key: 'related', text: 'Related work', tone: 'bl', hint: '“This is close to your work. Would you do it?”' });
  if (!p.minSalaryPaise) out.push({ key: 'no_salary', text: 'Salary missing', tone: 'a', hint: '“How much do you want a month?”' });
  return out;
}

const RANK: Record<FitLabel, number> = { full: 0, close: 1, weak: 2 };

/** A weak fit further than the person will travel: not worth reading out. */
export const farAndWeak = (f: Pick<PersonFit, 'label' | 'withinTravel'>) => f.label === 'weak' && f.withinTravel === false;
export const byFit = (a: Pick<PersonFit, 'label' | 'distanceKm'>, b: Pick<PersonFit, 'label' | 'distanceKm'>) =>
  RANK[a.label] - RANK[b.label] || (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999);
/** The jobs a card shows first: at most 3, best first; far weak ones only when there is nothing else. */
export function topFits(fits: PersonFit[]): PersonFit[] {
  const sorted = [...fits].sort(byFit);
  const near = sorted.filter((f) => !farAndWeak(f));
  return (near.length ? near : sorted).slice(0, 3);
}
/** Call-backs due, then never called, then paid, then best fit, then nearest. */
export function bestMatchOrder(a: DeskPerson, b: DeskPerson): number {
  return (
    Number(b.call.state === 'call_back_due') - Number(a.call.state === 'call_back_due') ||
    (a.best ? RANK[a.best] : 3) - (b.best ? RANK[b.best] : 3) ||
    Number(b.call.state === 'never_called') - Number(a.call.state === 'never_called') ||
    Number(b.paid99) - Number(a.paid99) ||
    (a.bestKm ?? 9999) - (b.bestKm ?? 9999) ||
    a.name.localeCompare(b.name)
  );
}

export const NO_REASON_TEXT: Record<string, string> = {
  too_far: 'too far', pay_too_low: 'pay too low', shift: 'shift / timing', kind_of_work: 'not this kind of work', wants_another_job: 'wants another job', other: 'other',
  salary: 'salary', experience: 'experience', distance: 'distance', already_filled: 'already filled',
};

/** The one line a card shows after a call: "✓ Said YES to The Food Cart · No to Royal classic (too far) · 11:42 AM · Sathya C". */
export function resultLine(p: Pick<DeskPerson, 'answers' | 'fits'>, vacancies: Array<Pick<WorkVacancyInfo, 'id' | 'business'>>): string | null {
  const answered = p.answers.filter((a) => a.answer);
  if (answered.length === 0) return null;
  const nameOf = (vacancyId: string) =>
    p.fits.find((f) => f.vacancyId === vacancyId)?.business.name ?? vacancies.find((v) => v.id === vacancyId)?.business.name ?? 'another job';
  const order = { yes: 0, maybe: 1, no: 2 } as const;
  const parts = [...answered]
    .sort((a, b) => order[a.answer!] - order[b.answer!])
    .map((a) => {
      if (a.answer === 'yes') return `Said YES to ${nameOf(a.vacancyId)}`;
      if (a.answer === 'maybe') return `Maybe to ${nameOf(a.vacancyId)}`;
      const reason = a.closedReason?.replace(/^(seeker|business):/, '');
      const who = a.closedReason?.startsWith('business:') ? `Owner said no · ${nameOf(a.vacancyId)}` : `No to ${nameOf(a.vacancyId)}`;
      return `${who}${reason ? ` (${NO_REASON_TEXT[reason] ?? reason})` : ''}`;
    });
  const last = [...answered].sort((a, b) => b.at.localeCompare(a.at))[0]!;
  return [`${answered.some((a) => a.answer === 'yes') ? '✓ ' : ''}${parts.join(' · ')}`, `${formatDayMonthIST(last.at)} ${formatTimeIST(last.at)}`, last.by === 'app' ? 'in the app' : last.by].filter(Boolean).join(' · ');
}

import { formatDateTimeIST, formatDayMonthIST, formatTimeIST, hhmmTo12h, hoursTextTo12h, istDateKey } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import type { WorkMark, WorkTries, WorkVacancy } from './types';

/** Every piece of wording on the vacancy work card that is not just a label, as plain functions so each rule has a test. */

/** "₹10,000–₹12,000 a month". */
export function payText(min: number | null, max: number | null, period: string | null): string {
  if (min === null && max === null) return 'Pay not set';
  const per = period === 'daily' ? 'a day' : 'a month';
  const lo = min ?? max!;
  return max !== null && min !== null && max !== min ? `${formatINR(lo)}–${formatINR(max)} ${per}` : `${formatINR(lo)} ${per}`;
}

/** "Wants ₹10,000–₹12,000 a month · this job pays ₹12,000 a month": his ask beside the job's pay. */
export function wantsVsJob(person: { minSalaryPaise: number; maxSalaryPaise: number; salaryPeriod: string | null }, job: Pick<WorkVacancy, 'salaryMinPaise' | 'salaryMaxPaise' | 'salaryPeriod'>): string {
  const wants = person.minSalaryPaise > 0 || person.maxSalaryPaise > 0 ? payText(person.minSalaryPaise, person.maxSalaryPaise, person.salaryPeriod) : 'pay not asked';
  return `Wants ${wants} · this job pays ${payText(job.salaryMinPaise, job.salaryMaxPaise, job.salaryPeriod)}`;
}

/** "Tried 2 times, last today 11:40 AM" / "Tried 1 time, last 24 Dec 4:10 PM"; null when nobody tried yet. */
export function triesText(tries: WorkTries | null | undefined, now: Date = new Date()): string | null {
  if (!tries || tries.count <= 0) return null;
  const times = `${tries.count} ${tries.count === 1 ? 'time' : 'times'}`;
  if (!tries.lastAt) return `Tried ${times}`;
  const last = istDateKey(tries.lastAt) === istDateKey(now) ? `today ${formatTimeIST(tries.lastAt)}` : formatDateTimeIST(tries.lastAt);
  return `Tried ${times}, last ${last}`;
}

/** The live result chips on a person: Interested / Call back at … ("not for this job" people are not in the list). */
export function markChip(mark: Pick<WorkMark, 'kind' | 'callBackAt'>): string | null {
  if (mark.kind === 'interested') return 'Interested';
  if (mark.kind === 'call_back') return mark.callBackAt ? `Call back ${formatDateTimeIST(mark.callBackAt)}` : 'Call back';
  return null;
}

const NOT_FOR_JOB: Record<string, string> = {
  too_far: 'Too far',
  pay_too_low: 'Pay too low',
  shift: 'Shift does not suit',
  kind_of_work: 'Not this kind of work',
  wants_another_job: 'Wants another job',
  other: 'Other',
};
const NOT_LOOKING: Record<string, string> = { got_job: 'Got a job', left_city: 'Left the city', later: 'Not looking now' };
export const NOT_FOR_JOB_CHOICES = Object.entries(NOT_FOR_JOB);
export const NOT_LOOKING_CHOICES = Object.entries(NOT_LOOKING);

/** "Not for this job: too far, by Deepa, 26 Dec" / "Not looking now: got a job, until 3 Jan". */
export function removedText(mark: { kind: string; reason: string | null; note: string | null; untilDate: string | null; at: string; by: string | null }): string {
  const why = mark.kind === 'not_looking' ? NOT_LOOKING[mark.reason ?? ''] ?? 'Not looking now' : NOT_FOR_JOB[mark.reason ?? ''] ?? 'Not for this job';
  const head = mark.kind === 'not_looking' ? `Not looking now: ${why.toLowerCase()}` : `Not for this job: ${why.toLowerCase()}`;
  return [head, mark.note, mark.kind === 'not_looking' && mark.untilDate ? `until ${formatDayMonthIST(mark.untilDate)}` : null, `${mark.by ? `by ${mark.by}, ` : ''}${formatDayMonthIST(mark.at)}`].filter(Boolean).join(' · ');
}

const INTERVIEW: Record<string, string> = { walk_in: 'Walk-in meeting', scheduled: 'Meeting at a set time' };

/** The facts under the vacancy title: pay, shift and hours, weekly off, who is wanted, how the interview goes. */
export function vacancyFacts(v: WorkVacancy, label: { weeklyOff: (day: string) => string; extras: (xs: string[]) => string }): string[] {
  const shiftTimes = v.shiftStartTime && v.shiftEndTime ? `${hhmmTo12h(v.shiftStartTime)} – ${hhmmTo12h(v.shiftEndTime)}` : v.workingHours ? hoursTextTo12h(v.workingHours) : null;
  const shift = [v.shift ? `${v.shift} shift` : null, shiftTimes].filter(Boolean).join(' ');
  const ageText = v.ageMin && v.ageMax ? `Age ${v.ageMin}–${v.ageMax}` : v.ageMin ? `Age ${v.ageMin}+` : v.ageMax ? `Age up to ${v.ageMax}` : null;
  const experience = v.experienceRequiredYears === undefined || v.experienceRequiredYears === null ? null : v.experienceRequiredYears > 0 ? `${v.experienceRequiredYears}+ yrs experience` : 'Fresher is fine';
  const gender = v.genderRequirement === 'male' ? 'Men only' : v.genderRequirement === 'female' ? 'Women only' : null;
  return [
    payText(v.salaryMinPaise, v.salaryMaxPaise, v.salaryPeriod),
    shift || null,
    v.weeklyOff ? `Weekly off ${label.weeklyOff(v.weeklyOff)}` : null,
    v.extras?.length ? label.extras(v.extras) : null,
    [gender, ageText, experience].filter(Boolean).join(' · ') || null,
    v.interviewType ? INTERVIEW[v.interviewType] ?? null : null,
    v.daysOpen === undefined ? null : v.daysOpen <= 0 ? 'Opened today' : `Open ${v.daysOpen} ${v.daysOpen === 1 ? 'day' : 'days'}`,
  ].filter((x): x is string => Boolean(x));
}

/** "4 wanted, 0 filled, 4 left". */
export function openingsText(v: Pick<WorkVacancy, 'openings' | 'wanted' | 'filled' | 'left'>): string {
  const wanted = v.wanted ?? v.openings;
  if (v.filled === undefined) return `${wanted} wanted`;
  return `${wanted} wanted, ${v.filled} filled, ${v.left ?? Math.max(0, wanted - v.filled)} left`;
}

/**
 * The payment of this vacancy in words, never a rupee figure. Whatever the server said ("Paid for 1 of 4 people, 3 not paid yet")
 * or "Payment not recorded" when it said nothing.
 */
export function paymentWords(v: Pick<WorkVacancy, 'id' | 'businessPayment'>): string {
  const own = v.businessPayment?.vacancies.find((x) => x.id === v.id);
  if (own?.words) return own.words;
  if (own) return own.paid ? 'Paid' : 'Not paid';
  if (v.businessPayment?.paid) return 'Business fee paid';
  return 'Payment not recorded';
}

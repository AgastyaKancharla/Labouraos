import type { ProfileKind } from '@/api/types';
import type { Params, ScreenName } from '../nav';

/** Which page an alert opens (plan 2.11). Pure; the same answer shape as `state/alerts.ts`. */
export interface AlertPage {
  name: ScreenName;
  params?: Params;
}
type Row = readonly [kind: RegExp, page: ScreenName];

const SEEKER: readonly Row[] = [
  [/^job_match$/, 'J14-Jobs'],
  [/^interest_from_business$/, 'J44-BusinessWantsYou'],
  [/^(meeting_match|interest_both)$/, 'J33b-Waiting'],
  [/^meeting_waiting$/, 'J34-PickTime'],
  [/^(meeting_fixed|interview_booked|interviews_today|interview_reminder.*)$/, 'J35-Interview'],
  [/^(match_gone|selection_cancelled|interview_cancelled|offer_.*)$/, 'J31-Applications'],
  [/^(interview_result_due|offer_check)$/, 'J37-HowDidItGo'],
  [/^interview_not_selected$/, 'J38-NotSelected'],
  [/^(interview_selected|joining_.*|job_checkin)$/, 'J39-Selected'],
  [/^(payment_confirmed|fee_paid)$/, 'J50-Payments'],
  [/^refund_/, 'J41-MoneyBackStatus'],
  [/^id_check_approved$/, 'J28-IdChecking'],
  [/^id_check_retry$/, 'J26-IdCard'],
  [/^hit_recorded$/, 'J42-Hits'],
];
const BUSINESS: readonly Row[] = [
  [/^(interest_from_job_seeker|candidates_shared|meeting_not_taken)$/, 'B17-Applicants'],
  [/^(meeting_match|interest_both)$/, 'B20-ChoosePlan'],
  [/^meeting_needs_times$/, 'B23-InterviewTime'],
  [/^(meeting_fixed|interview_booked|interview_reminder.*)$/, 'B25-Interview'],
  [/^(interview_result_due|offer_check)$/, 'B26-Result'],
  [/^(interviews_today|interview_.*|selection_cancelled)$/, 'B24-Interviews'],
  [/^(payment_.*|fee_paid|refund_.*|selected_pay_fee)$/, 'B36-Payments'],
  [/^joining_/, 'B31-Worker'],
  [/^(claim_decided|replacement_.*)$/, 'B33-ReplacementStatus'],
  [/^vacancy_/, 'B15-OneJob'],
];
const PARTNER: readonly Row[] = [
  [/^referral_/, 'R14-People'],
  [/^payout_/, 'R15-Earnings'],
];
const ROWS: Record<ProfileKind, readonly Row[]> = { job_seeker: SEEKER, business: BUSINESS, referral_partner: PARTNER };
const HOMES: Record<ProfileKind, ScreenName> = { job_seeker: 'J10-Home', business: 'B10-Home', referral_partner: 'R10-Home' };
const LISTS: Record<ProfileKind, ScreenName> = { job_seeker: 'J48-Notifications', business: 'B40-Notifications', referral_partner: 'R18-Notifications' };
/** A page about one thing needs to know which; without it, this list opens. */
const NEEDS: Partial<Record<ScreenName, readonly [param: string, list: ScreenName]>> = {
  'J44-BusinessWantsYou': ['job', 'J31-Applications'], 'J33b-Waiting': ['job', 'J31-Applications'], 'J34-PickTime': ['job', 'J31-Applications'], 'J37-HowDidItGo': ['job', 'J31-Applications'],
  'B20-ChoosePlan': ['ref', 'B17-Applicants'], 'B23-InterviewTime': ['ref', 'B24-Interviews'], 'B25-Interview': ['ref', 'B24-Interviews'], 'B26-Result': ['ref', 'B24-Interviews'],
  'B15-OneJob': ['vacancy', 'B14-Jobs'], 'B31-Worker': ['placement', 'B30-MyStaff'], 'B33-ReplacementStatus': ['placement', 'B30-MyStaff'],
};

/** Anything unknown opens that side's Home. Only ids go into the address, never a word of the message. */
export function alertScreen(kind: string, role: ProfileKind | null, data: Record<string, unknown> = {}): AlertPage {
  const k = kind.toLowerCase();
  if (k === 'chat_reply') return { name: 'H04-Chat' };
  if (!role) return { name: 'H01-Help' };
  if (k === 'promotion') return { name: LISTS[role] };
  const name = ROWS[role].find(([test]) => test.test(k))?.[1] ?? HOMES[role];
  const id = (key: string) => (typeof data[key] === 'string' && data[key] ? (data[key] as string) : undefined);
  const params: Params = {
    ...(id('vacancyId') ? { [role === 'business' ? 'vacancy' : 'job']: id('vacancyId') } : {}),
    ...(id('ref') ? { ref: id('ref') } : {}),
    ...(id('meetingId') ? { meeting: id('meetingId') } : {}),
    ...(id('interviewId') ? { interview: id('interviewId') } : {}),
    ...(id('placementId') ? { placement: id('placementId') } : {}),
  };
  const needs = NEEDS[name];
  const page = needs && !params[needs[0]] ? needs[1] : name;
  return Object.keys(params).length > 0 ? { name: page, params } : { name: page };
}

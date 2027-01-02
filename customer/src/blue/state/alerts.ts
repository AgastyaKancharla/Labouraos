import type { ProfileKind } from '@/api/types';
import type { Params, ScreenName } from '../nav';
import { HOME } from './session';

/**
 * The page a message is about, for a tapped notification and for a row under Alerts (J48, B40, R18). The server sends a
 * `kind` (src/modules/customer-notification/customer-notification.constants.ts) and sometimes ids. Only screens named here
 * can be opened: a message can never open an address of its own. Anything unknown opens that side's Home.
 */
export interface Target {
  name: ScreenName;
  params?: Params;
}

const JOB_SEEKER: readonly [RegExp, ScreenName][] = [
  [/^interest_|^meeting_match$/, 'J31-Applications'],
  [/^(meeting_waiting|interview_booked|offer_)/, 'J44-BusinessWantsYou'],
  [/^(meeting_fixed|interview_reminder)/, 'J35-Interview'],
  [/^(interview_selected|joining_)/, 'J39-Selected'],
  [/^interview_not_selected$/, 'J38-NotSelected'],
  [/^(interview_cancelled|selection_cancelled|match_gone|job_checkin)$/, 'J31-Applications'],
  [/^job_match$/, 'J14-Jobs'],
  [/^hit_/, 'J42-Hits'],
  [/^id_check_retry$/, 'J29-IdNotClear'],
  [/^payment_/, 'J50-Payments'],
  [/^refund_/, 'J41-MoneyBackStatus'],
];
const BUSINESS: readonly [RegExp, ScreenName][] = [
  [/^(interest_|candidates_shared)/, 'B17-Applicants'],
  [/^(meeting_needs_times|meeting_not_taken|meeting_match)$/, 'B17-Applicants'],
  [/^interview_result_due$/, 'B26-Result'],
  [/^(meeting_fixed|interview)/, 'B24-Interviews'],
  [/^(joining_|selected_pay_fee)/, 'B30-MyStaff'],
  [/^(claim_|replacement_)/, 'B33-ReplacementStatus'],
  [/^(fee_paid|refund_|payment_)/, 'B36-Payments'],
  [/^vacancy_/, 'B14-Jobs'],
  [/^(shop_check_|business_approved|visit_booked)/, 'B34-Profile'],
];
const PARTNER: readonly [RegExp, ScreenName][] = [
  [/^referral_/, 'R14-People'],
  [/^payout_/, 'R15-Earnings'],
];
const PAGES: Record<ProfileKind, readonly [RegExp, ScreenName][]> = { job_seeker: JOB_SEEKER, business: BUSINESS, referral_partner: PARTNER };
const ALERTS: Record<ProfileKind, ScreenName> = { job_seeker: 'J48-Notifications', business: 'B40-Notifications', referral_partner: 'R18-Notifications' };
/** Ids a page may need; nothing else of a message goes into an address. */
const IDS = ['interviewId', 'vacancyId', 'matchId', 'placementId', 'claimId'] as const;

export function alertTarget(kind: string, role: ProfileKind | null, data: Record<string, unknown> = {}): Target {
  const k = kind.toLowerCase();
  if (k === 'chat_reply') return { name: 'H04-Chat' };
  if (!role) return { name: 'H01-Help' };
  if (k === 'promotion') return { name: ALERTS[role] };
  const name = PAGES[role].find(([test]) => test.test(k))?.[1] ?? HOME[role];
  const params = Object.fromEntries(IDS.filter((id) => typeof data[id] === 'string' && data[id]).map((id) => [id, data[id] as string]));
  return Object.keys(params).length ? { name, params } : { name };
}

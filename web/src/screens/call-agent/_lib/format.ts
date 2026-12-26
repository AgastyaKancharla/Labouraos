import type { Translate } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { formatDayMonthIST, istDateKey } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import type { WorkItem } from './api';

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** "6 PM", "11:30 AM" in IST. */
export function time12(iso: string | Date): string {
  const d = new Date(new Date(iso).getTime() + IST_OFFSET_MS);
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const suffix = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** "09:00" → "9 AM". */
export function clock12(hhmm: string): string {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  const suffix = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** "Today 6:15 PM", "Tomorrow 10 AM", "Yesterday 10 AM", "12 Nov 10 AM". */
export function whenLabel(iso: string, now: Date, t: Translate): string {
  const key = istDateKey(iso);
  const today = istDateKey(now);
  const tomorrow = istDateKey(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  const yesterday = istDateKey(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  const day = key === today ? t('ca.today') : key === tomorrow ? t('ca.tomorrow') : key === yesterday ? t('ca.yesterday') : formatDayMonthIST(iso);
  return `${day} ${time12(iso)}`;
}

/** Today's time alone ("10 AM"); any other day with its date ("Yesterday 10 AM", "12 Nov 10 AM"). */
export function whenShort(iso: string, now: Date, t: Translate): string {
  return istDateKey(iso) === istDateKey(now) ? time12(iso) : whenLabel(iso, now, t);
}

/** "1h 48m", "12m". */
export function durationHM(seconds: number): string {
  const total = Math.max(0, Math.round(seconds / 60));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h > 0) return m === 0 ? `${h}h` : `${h}h ${m}m`;
  return `${m}m`;
}

/** "03:12" */
export function stopwatch(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function salaryRange(minPaise: number, maxPaise: number): string {
  return minPaise === maxPaise ? formatINR(minPaise) : `${formatINR(minPaise)}–${formatINR(maxPaise).replace('₹', '')}`;
}

const FOLLOW_UP_KINDS = [
  'not_selected_day_7',
  'not_selected_day_30',
  'not_selected_day_90',
  'placement_check_in_day_7',
  'placement_check_in_day_30',
  'refund_check',
  'exit_call',
  'interview_time_change',
  'joining_tomorrow',
  'joining_date_agree',
  'interview_result_chase',
  'fee_chase',
  'mutual_interest',
  'app_shop_check',
] as const;

export function followUpKindLabel(kind: string, t: Translate): string {
  return (FOLLOW_UP_KINDS as readonly string[]).includes(kind) ? t(`ca.fu.${kind}` as MessageKey) : kind;
}

export type Tone = 'tr' | 'ta' | 'tc' | 'tb' | 'tn' | 'tg' | 'tt';

/** The coloured tag on a work-list row (CA03 design). */
export function reasonTag(item: WorkItem, t: Translate, now: Date): { text: string; tone: Tone } {
  const d = item.detail;
  if (item.priority && item.guaranteeDay && item.guaranteeDays && item.kind === 'close_to_refund') {
    return { text: t('ca.reason.day', { day: item.guaranteeDay, days: item.guaranteeDays }), tone: 'tr' };
  }
  switch (item.kind) {
    case 'close_to_refund':
      return { text: t('ca.reason.day', { day: item.guaranteeDay ?? 0, days: item.guaranteeDays ?? 30 }), tone: 'tr' };
    case 'chat_request':
      return { text: t('cr.reason.chatRequest'), tone: 'tr' };
    case 'callback':
      // 6 Dec 2026: "Ask us to change" a locked detail in the Laboura app.
      if (d.appTopic === 'profile_change') return { text: t('ca.reason.profileChange', { time: whenShort(item.dueAt, now, t) }), tone: 'tc' };
      // 21 Dec 2026: registered by our team, the app could not open the record and promised a call.
      if (d.appTopic === 'app_connect') return { text: t('ca.reason.appConnect', { time: whenShort(item.dueAt, now, t) }), tone: 'tc' };
      return { text: t('ca.reason.callback', { time: whenShort(item.dueAt, now, t) }), tone: 'tc' };
    case 'missed_call': {
      const count = Number(d.count ?? 1);
      const last = String(d.lastCalledAt ?? item.dueAt);
      return count > 1
        ? { text: t('ca.reason.missedCallMany', { count, time: whenShort(last, now, t) }), tone: 'tc' }
        : { text: t('ca.reason.missedCall', { time: whenShort(item.dueAt, now, t) }), tone: 'tc' };
    }
    case 'retry':
      // 1 Dec: the owner liked him in the shop but the field agent couldn't reach him.
      if (d.likedTrade) return { text: t('ca.reason.likedJob', { trade: String(d.likedTrade), business: String(d.likedBusiness ?? '') }), tone: 'ta' };
      return { text: t('ca.reason.retry', { time: whenLabel(item.dueAt, now, t) }), tone: 'tn' };
    case 'offer_reply':
      // 1 Dec: a reply due on another day says the day ("Offer reply by 3 Dec 9:54 PM"), not just the time.
      // 4 Dec: an interview before the 48 hours end needs his reply before it, not by the later deadline.
      if (interviewComesFirst(d)) return { text: t('ca.reason.offerReplyBeforeInterview', { time: whenShort(String(d.slotStartsAt), now, t) }), tone: 'ta' };
      return { text: t('ca.reason.offerReply', { time: whenShort(String(d.replyDueAt), now, t) }), tone: 'ta' };
    case 'interview_today':
      return { text: t('ca.reason.interviewToday', { time: time12(String(d.slotStartsAt)) }), tone: 'ta' };
    case 'refund_check':
      return { text: t('ca.reason.refundCheck'), tone: 'tt' };
    case 'follow_up':
      return { text: t('ca.reason.followUp', { kind: followUpKindLabel(String(d.followUpKind ?? ''), t) }), tone: 'tb' };
    case 'stuck_registration':
      return { text: stuckLabel(String(d.step ?? ''), Number(d.failures ?? 0), t), tone: 'tn' };
    case 'win_back':
      return { text: t('ca.reason.winBack'), tone: 'tg' };
    case 'signup_payment':
      return { text: t('ca.reason.signupPayment'), tone: 'tr' };
    case 'signup_help':
      return { text: t('ca.reason.signupHelp', { step: signupStepLabel(String(d.step ?? ''), t) }), tone: 'tb' };
    default:
      return { text: item.kind, tone: 'tn' };
  }
}

const STUCK_STEPS = ['consent', 'selfie', 'id_check', 'id_team_lead_check', 'trade_pending', 'payment', 'payment_failed'] as const;

export function stuckLabel(step: string, failures: number, t: Translate): string {
  if (!(STUCK_STEPS as readonly string[]).includes(step)) return step;
  return t(`ca.stuck.${step}` as MessageKey, { count: failures });
}

/** Why a row cannot be called now. Never the time of day: calls at any time (owner decision, 5 Dec 2026). */
export function lockedLabel(item: WorkItem, t: Translate, now: Date): string | null {
  switch (item.lockedReason) {
    case null:
      return null;
    case 'due_later':
      return t('ca.locked.due_later', { time: whenLabel(item.dueAt, now, t) });
    case 'no_call_consent':
      return t('ca.locked.no_call_consent');
    case 'no_matching_consent':
      return t('ca.locked.no_matching_consent');
    case 'do_not_call':
      return t('ca.locked.do_not_call');
    case 'wrong_number':
      return t('ca.locked.wrong_number');
    default:
      return item.lockedReason;
  }
}

/** Where a person opens: the one profile route, by their ID. */
export function personRef(item: { code: string | null; subjectId: string }): string {
  return item.code ?? item.subjectId;
}

/**
 * The person page or business page for a missed call, a callback or a chat request (owner, 23 Dec 2026: every list opens the
 * one page with the timeline). The other work (follow-ups, offers, stuck registrations) keeps opening the profile, whose call
 * carries that work's own purpose. Null = open the profile.
 */
export function personPageScreen(item: { kind: string; subjectType: string }): 'PP-Person' | 'PP-Business' | null {
  if (item.kind !== 'missed_call' && item.kind !== 'callback' && item.kind !== 'chat_request') return null;
  return item.subjectType === 'job_seeker' ? 'PP-Person' : item.subjectType === 'business' ? 'PP-Business' : null;
}

/** "Why he is on your list: …" (CA04). */
export function whyText(item: WorkItem, t: Translate): string {
  const d = item.detail;
  switch (item.kind) {
    case 'close_to_refund':
      return t('ca.why.close_to_refund', { day: item.guaranteeDay ?? 0, days: item.guaranteeDays ?? 30 });
    case 'chat_request':
      return String(d.note ?? '') || t('cr.why.chatRequest');
    case 'callback':
      if (d.appTopic === 'profile_change') return t('ca.why.profileChange', { note: String(d.appNote ?? '').replace(/^Wants to change:\s*/i, '') || t('ca.why.profileChangeSome') });
      if (d.appTopic === 'app_connect') return t('ca.why.appConnect');
      return t('ca.why.callback', { time: time12(item.dueAt) });
    case 'missed_call':
      return t('ca.why.missed_call', { time: time12(item.dueAt) });
    case 'retry':
      if (d.likedTrade) return t('ca.why.likedJob', { business: String(d.likedBusiness ?? ''), trade: String(d.likedTrade), by: String(d.likedByName ?? t('ca.why.theFieldAgent')) });
      return t('ca.why.retry');
    case 'refund_check':
      return t('ca.why.refund_check');
    case 'follow_up':
      if (d.followUpKind === 'joining_date_agree') return t('ca.why.joining_date_agree', { business: String(d.businessName ?? '') });
      if (d.followUpKind === 'interview_result_chase') return t('ca.why.interview_result_chase', { business: String(d.businessName ?? '') });
      if (d.followUpKind === 'fee_chase') return t('ca.why.fee_chase', { business: String(d.businessName ?? '') });
      if (d.followUpKind === 'mutual_interest') {
        return d.businessName ? t('ca.why.mutual_interest', { business: String(d.businessName) }) : t('ca.why.mutual_interest_plain');
      }
      if (d.followUpKind === 'app_shop_check') return t('ca.why.app_shop_check');
      if (d.followUpKind === 'joining_tomorrow') return t('ca.why.joining_tomorrow', { business: String(d.businessName ?? '') });
      return d.businessName
        ? t('ca.why.follow_up', { business: String(d.businessName), kind: followUpKindLabel(String(d.followUpKind), t) })
        : t('ca.why.follow_up_plain', { kind: followUpKindLabel(String(d.followUpKind), t) });
    case 'offer_reply':
      if (interviewComesFirst(d)) return t('ca.why.offer_reply_before_interview', { time: time12(String(d.slotStartsAt)) });
      return t('ca.why.offer_reply', { time: time12(String(d.replyDueAt)) });
    case 'interview_today':
      return t('ca.why.interview_today', { time: time12(String(d.slotStartsAt)) });
    case 'stuck_registration':
      return t('ca.why.stuck_registration');
    case 'win_back':
      return t('ca.why.win_back');
    case 'signup_help':
    case 'signup_payment':
      return t('ca.why.signup_help', { step: signupStepLabel(String(d.step ?? ''), t) });
    default:
      return '';
  }
}


const SIGNUP_STEPS = [
  'profile', 'business_form', 'details', 'consent', 'selfie', 'id_check', 'terms', 'payment', 'payment_failed',
  'agreement', 'visit_booked', 'visit_done', 'approval', 'upi', 'complete',
] as const;

/** An app sign-up step in the agent's language ("selfie", "ID check"…). */
export function signupStepLabel(step: string, t: Translate): string {
  return (SIGNUP_STEPS as readonly string[]).includes(step) ? t(`ca.signup.step.${step}` as MessageKey) : step;
}

/** The script hint for a sign-up help call (falls back to the general one). */
export function signupScript(hint: string, t: Translate): string {
  const key = `ca.signup.script.${hint}`;
  return key in SIGNUP_SCRIPT_KEYS ? t(key as MessageKey) : t('ca.signup.script.default');
}

const SIGNUP_SCRIPT_KEYS: Record<string, true> = Object.fromEntries(
  [
    'job_seeker.consent', 'job_seeker.selfie', 'job_seeker.id_check', 'job_seeker.terms', 'job_seeker.payment', 'job_seeker.payment_failed',
    'business.agreement', 'business.visit_booked', 'business.visit_done', 'business.approval',
    'referral.terms', 'referral.selfie', 'referral.id_check', 'referral.upi',
  ].map((k) => [`ca.signup.script.${k}`, true]),
);

/** True for the two app sign-up kinds on the work list. */
export function isSignupItem(item: { kind: string }): boolean {
  return item.kind === 'signup_help' || item.kind === 'signup_payment';
}

/**
 * 4 Dec (live test): the offer's interview starts before its reply deadline (replyDueAt, 48 hours
 * after the offer). The deadline does not change; the wording asks for his reply before the interview.
 */
export function interviewComesFirst(d: { slotStartsAt?: unknown; replyDueAt?: unknown }): boolean {
  if (!d.slotStartsAt || !d.replyDueAt) return false;
  const slot = new Date(String(d.slotStartsAt)).getTime();
  const due = new Date(String(d.replyDueAt)).getTime();
  return Number.isFinite(slot) && Number.isFinite(due) && slot < due;
}

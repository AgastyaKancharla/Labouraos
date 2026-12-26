import { CUSTOMER_EVENTS, CustomerEventKind } from './customer-notification.constants';
import { formatDayTime12IST } from '../../common/time/clock12';

/**
 * Notification wording, in English only (Master Guide rev 193, decided 17
 * Nov). One title and one body per event; the same text is the inbox copy and
 * the push.
 *
 * Lock-screen rule (proposal 5.4): no private details. Never a business name,
 * an address, a phone number, a rupee amount or a reason here: "You have an
 * interview tomorrow. Open Laboura", and the app shows the details after
 * sign-in. A referral partner sees a first name only (decided, question 18).
 *
 * Push and in-app wording needs no DLT or Meta approval; the same text can
 * seed the SMS and WhatsApp templates later (proposal 5.4).
 */

/** English only (rev 193); a stored 'kn' or 'hi' from before is read as English. */
export type CustomerLanguage = 'en';

export interface Wording {
  title: string;
  body: string;
}

export const CUSTOMER_NOTIFICATION_WORDING: Record<CustomerEventKind, Record<CustomerLanguage, Wording>> = {
  signup_reminder: {
    en: { title: 'Finish your Laboura sign-up', body: '{stepsLeft} steps left. Tap to continue where you stopped.' },
  },
  id_check_approved: {
    en: { title: 'ID check done', body: 'Your identity is verified. Open Laboura for the next step.' },
  },
  id_check_retry: {
    en: { title: 'ID check needs another try', body: 'We could not finish your ID check. Open Laboura to try again.' },
  },
  payment_confirmed: {
    // Rev 211: the 30 days start when he is paid AND his ID is verified (it may already be).
    en: { title: 'Payment received', body: 'Your receipt is in Laboura. Your {days}-day guarantee runs from when your ID is verified.' },
  },
  fee_paid: {
    en: { title: 'Payment received', body: 'Thank you. Your invoice and the candidate details are in Laboura.' },
  },
  replacement_cancelled: {
    en: { title: 'Replacement cancelled', body: 'The salary difference was not paid in time, so this replacement was cancelled. We keep looking for another.' },
  },
  interview_cancelled: {
    en: { title: 'Interview cancelled', body: 'This interview is cancelled. Open Laboura for details.' },
  },
  selection_cancelled: {
    en: { title: 'Selection cancelled', body: 'The business did not complete its payment, so this job is cancelled. You are back on the list for new jobs.' },
  },
  job_match: {
    en: { title: 'A new job that suits you', body: 'Open Laboura to see it and tap "I\'m interested".' },
  },
  interest_from_business: {
    en: { title: 'A business is interested in you', body: 'Open Laboura to see the job and tap "Interested".' },
  },
  meeting_match: {
    en: { title: 'Both of you are interested', body: 'Open Laboura to see the next step for the interview.' },
  },
  meeting_waiting: {
    en: { title: 'An interview is waiting for you', body: 'Pick a time in Laboura within {hours} hours, or the business can choose someone else.' },
  },
  meeting_fixed: {
    en: { title: 'Your interview is fixed', body: 'Open Laboura for the name, the time and the place.' },
  },
  meeting_not_taken: {
    en: { title: 'This person did not take the interview', body: 'Open Laboura to pick the next person. You do not pay again for this position.' },
  },
  shop_check_ok: {
    en: { title: 'Your shop is confirmed', body: 'Open Laboura to fix an interview with the people who are interested.' },
  },
  shop_check_not_ok: {
    en: { title: 'We could not confirm your shop', body: 'Your jobs are not shown now. Talk to us in Help in Laboura.' },
  },
  match_gone: {
    en: { title: 'A job is no longer open', body: 'One job you matched with is closed. You paid nothing for it. Open Laboura to see other jobs.' },
  },
  meeting_needs_times: {
    en: { title: 'Please pick new interview times', body: 'The times you picked have passed. Open Laboura to pick new ones.' },
  },
  interview_booked: {
    en: { title: 'You have an interview offer', body: 'Reply within {hours} hours. Open Laboura for the details.' },
  },
  interview_reminder_tomorrow: {
    en: { title: 'Interview tomorrow', body: 'You have an interview tomorrow. Open Laboura for the time.' },
  },
  interview_reminder_soon: {
    en: { title: 'Interview in 2 hours', body: 'Your interview is in about 2 hours. Open Laboura for directions.' },
  },
  interview_selected: {
    // The business still has its part to do (its fee, the joining date), so no promise of the job here.
    en: { title: 'Good news about your interview', body: 'You were selected. The Laboura team will call you with the next step.' },
  },
  interview_not_selected: {
    // Never the reason. "Not selected" is never a hit (AGENTS.md section 6) and he stays in matching: the hook sends this only while he is active.
    en: { title: 'About your interview', body: 'You were not selected this time. This is not a hit. Laboura keeps looking for other jobs for you.' },
  },
  offer_check: {
    en: { title: 'Did they offer you the job?', body: 'Tell us in Laboura: yes or no.' },
  },
  joining_confirmed: {
    // Owner decision 5 Dec 2026: sent when the fee is paid — a future date ("Tue 8 Dec 2026, 9:00 AM"), never "joined".
    // The job seeker's app shows no joining date, so the date is here (a date is no private detail).
    en: { title: 'Joining date confirmed', body: 'The joining is confirmed for {joiningDay}. Laboura calls on the joining day to check.' },
  },
  joining_moved: {
    en: { title: 'Joining date changed', body: 'The joining date has moved. Open Laboura to see the new date.' },
  },
  joining_day_check: {
    en: { title: 'Joining day', body: 'Today is the joining day. Tell us in Laboura if it happened.' },
  },
  job_checkin: {
    en: { title: 'How is your new job?', body: 'Day {day} in your new job. Is everything going well? Tap if you need help.' },
  },
  hit_recorded: {
    en: { title: 'A hit was recorded', body: 'Open Laboura to see why, and how to ask for a review.' },
  },
  guarantee_countdown: {
    en: { title: 'Guarantee update', body: '{daysLeft} days left in your guarantee. Open Laboura for your status.' },
  },
  refund_approved: {
    en: { title: 'Refund approved', body: 'Your refund is approved. Laboura will pay it to your UPI soon.' },
  },
  refund_paid: {
    en: { title: 'Refund paid', body: 'Your refund has been paid. The UPI reference is in Laboura.' },
  },
  visit_booked: {
    en: { title: 'Visit booked', body: '{agentFirstName} from Laboura will visit you on {when}.' },
  },
  business_approved: {
    en: { title: 'Your business is verified', body: 'Laboura can now share candidates with you. Open Laboura.' },
  },
  vacancy_confirmed: {
    en: { title: 'Vacancy confirmed', body: 'Vacancy {vacancyCode} is confirmed. We will look for candidates.' },
  },
  candidates_shared: {
    en: { title: 'New candidates for you', body: 'Laboura shared candidates for your vacancy. Open Laboura to see them.' },
  },
  interest_from_job_seeker: {
    en: { title: 'Someone suitable is interested in your vacancy', body: 'Open Laboura to see them and tap "Interested".' },
  },
  interest_both: {
    en: { title: 'Both of you are interested', body: 'Laboura will call you to fix the interview.' },
  },
  interview_result_due: {
    en: { title: 'Record the interview result', body: 'Please record the interview result in Laboura.' },
  },
  selected_pay_fee: {
    en: { title: 'Candidate selected: pay to confirm', body: 'Pay the fee within {hours} hours to confirm the joining. Open Laboura.' },
  },
  claim_decided: {
    en: { title: 'Replacement claim decided', body: 'There is a decision on your replacement claim. Open Laboura.' },
  },
  replacement_found: {
    en: { title: 'Replacement found', body: 'Laboura found a replacement candidate for you. Open Laboura.' },
  },
  interviews_today: {
    en: { title: 'Interviews today', body: '{count} candidate interviews at your business today. Open Laboura for the times.' },
  },
  referral_registered: {
    en: { title: 'New referral', body: '{firstName} registered with your link.' },
  },
  referral_paid: {
    en: { title: 'Referral update', body: '{firstName} has paid and is now looking for a job with Laboura.' },
  },
  referral_joined: {
    en: { title: 'Your referral joined a job', body: '{firstName} joined a job. Your reward is now due. Open Laboura.' },
  },
  payout_approved: {
    en: { title: 'Payout approved', body: 'Your referral payout is approved. Laboura will pay it to your UPI soon.' },
  },
  payout_paid: {
    en: { title: 'Payout paid', body: 'Your referral payout has been paid. The UPI reference is in Laboura.' },
  },
  payout_details_changed: {
    en: { title: 'Payout details changed', body: 'Your UPI ID or bank account was changed. We use it from {when}. Not you? Open Laboura to cancel it, or call us.' },
  },
  payout_details_active: {
    en: { title: 'New payout details in use', body: 'Your new UPI ID or bank account is now used for your payments. Not you? Call Laboura now.' },
  },
  payout_failed: {
    en: { title: 'Payment failed', body: 'We could not pay your referral reward. Check your UPI details in Laboura. We pay it again once they are right.' },
  },
  app_chat_reply: {
    en: { title: 'Laboura replied to your chat', body: 'Open Laboura to read the reply.' },
  },
  promotion: {
    en: { title: 'News from Laboura', body: 'Open Laboura to see what is new.' },
  },
};

export function isCustomerLanguage(value: unknown): value is CustomerLanguage {
  return value === 'en';
}

export type WordingVars = Record<string, string | number | Date>;

/** Formats a value for a placeholder: dates in IST, in the person's language. */
function formatVar(value: string | number | Date): string {
  if (value instanceof Date) {
    // 23 Dec 2026: always the 12-hour clock with AM/PM, India time (not the locale's own "2:00 pm"). English only.
    return formatDayTime12IST(value);
  }
  return String(value);
}

function fill(template: string, vars: WordingVars): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? formatVar(vars[name]) : match,
  );
}

/**
 * The title and body of one event in one language. Unknown languages fall
 * back to English. Throws when a placeholder the event needs is missing, so a
 * caller can never send "{firstName} joined a job".
 */
export function renderWording(kind: CustomerEventKind, language: string, vars: WordingVars = {}): Wording & { language: CustomerLanguage } {
  const lang: CustomerLanguage = isCustomerLanguage(language) ? language : 'en';
  const missing = CUSTOMER_EVENTS[kind].vars.filter((name) => !Object.prototype.hasOwnProperty.call(vars, name));
  if (missing.length > 0) {
    throw new Error(`Notification ${kind} needs ${missing.join(', ')}`);
  }
  const wording = CUSTOMER_NOTIFICATION_WORDING[kind][lang];
  return { title: fill(wording.title, vars), body: fill(wording.body, vars), language: lang };
}

/**
 * Lock-screen text for events whose inbox copy names another person (privacy
 * review L1): the push says "Someone you referred …"; the first name is shown
 * only in the app's inbox, after sign-in. No placeholders.
 */
export const LOCK_SCREEN_WORDING: Partial<Record<CustomerEventKind, Record<CustomerLanguage, Wording>>> = {
  referral_registered: {
    en: { title: 'New referral', body: 'Someone you referred registered with your link. Open Laboura.' },
  },
  referral_paid: {
    en: { title: 'Referral update', body: 'Someone you referred has paid and is now looking for a job with Laboura.' },
  },
  referral_joined: {
    en: { title: 'Your referral joined a job', body: 'Someone you referred joined a job. Your reward is now due. Open Laboura.' },
  },
};

/** The push's title and body: the lock-screen text when the event has one, else the inbox copy. */
export function pushWording(kind: string, language: string, inbox: Wording): Wording {
  const table = LOCK_SCREEN_WORDING[kind as CustomerEventKind];
  if (!table) return inbox;
  return table[isCustomerLanguage(language) ? language : 'en'];
}

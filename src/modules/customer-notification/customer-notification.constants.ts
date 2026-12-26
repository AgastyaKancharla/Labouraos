/**
 * The closed list of customer app notifications (customer app proposal,
 * section 5.3 "Which events notify whom", plus the sign-up reminders of 4.2).
 * Every event has a wording key of the same name in
 * customer-notification.wording.ts, in Kannada, Hindi and English.
 *
 * A push or in-app message is NEVER a contact attempt and never counts toward
 * a hit (C17, proposal 5.2): these rows are logged in MessageLog with the
 * channel `push` or `in_app` and the subject `customer_account`, so nothing
 * that counts SMS/WhatsApp attempts for a job seeker can ever see them.
 */

export type CustomerNotificationCategory = 'service' | 'job_updates' | 'promotions';
export type CustomerNotificationPriority = 'normal' | 'urgent';
export type CustomerAudience = 'job_seeker' | 'business' | 'referral';

export interface CustomerEventDefinition {
  /** service, job_updates or promotions: the three switches (proposal 5.4). */
  category: CustomerNotificationCategory;
  /** urgent: never held by the daily cap; still waits for 9 AM in quiet hours (Q21). */
  priority: CustomerNotificationPriority;
  /**
   * Can be a receipt for something the person just did themselves (a payment):
   * such a receipt is sent at once, even in quiet hours, and not counted in the
   * daily cap (proposal 5.4). Only when the caller says the person did it
   * (NotifyOptions.selfAction, e.g. a card payment confirmed by the gateway) and
   * the event reaches exactly one account (privacy review M3).
   */
  selfAction?: boolean;
  /**
   * Business recipients: only owner profiles with no branch limit (the people
   * who may see money; same rule as CustomerScopeService.assertBusinessOwner).
   * Never HR, supervisors or branch managers (privacy review M4).
   */
  businessOwnersOnly?: boolean;
  /** Who it is for (documentation and tests; recipients come from the caller). */
  audience: readonly CustomerAudience[];
  /** Screen the app opens on tap (customer/src/push/deepLinks.ts maps it). */
  deepLink: '/home' | '/inbox' | '/settings' | '/chat' | '/earnings';
  /** Placeholders the wording uses; the caller must pass every one. */
  vars: readonly string[];
}

export const CUSTOMER_EVENTS = {
  // --- Sign-up (proposal 4.2): sent by the sign-up tracker (Agent D) ---
  signup_reminder: { category: 'service', priority: 'normal', audience: ['job_seeker', 'business', 'referral'], deepLink: '/home', vars: ['stepsLeft'] },

  // --- Identity check ---
  id_check_approved: { category: 'service', priority: 'normal', audience: ['job_seeker', 'referral'], deepLink: '/home', vars: [] },
  id_check_retry: { category: 'service', priority: 'normal', audience: ['job_seeker', 'referral'], deepLink: '/home', vars: [] },

  // --- Payments in (receipts: the person just paid) ---
  payment_confirmed: { category: 'service', priority: 'normal', selfAction: true, audience: ['job_seeker'], deepLink: '/home', vars: ['days'] },
  fee_paid: { category: 'service', priority: 'normal', selfAction: true, businessOwnersOnly: true, audience: ['business'], deepLink: '/home', vars: [] },
  /** M2 (rev 178): a replacement's salary difference was not paid in time, so the replacement was cancelled. */
  replacement_cancelled: { category: 'service', priority: 'normal', businessOwnersOnly: true, audience: ['business'], deepLink: '/home', vars: [] },
  /** M10 (rev 178): the business was suspended, so its confirmed interview is cancelled; 4 Dec 2026: also staff's "Cancel interview". */
  interview_cancelled: { category: 'service', priority: 'urgent', audience: ['job_seeker', 'business'], deepLink: '/home', vars: [] },
  /** M2 (rev 178): the job seeker selected as a replacement — the business did not pay its part, so the selection is cancelled. */
  selection_cancelled: { category: 'service', priority: 'normal', audience: ['job_seeker'], deepLink: '/home', vars: [] },

  // --- Job seeker journey ---
  job_match: { category: 'job_updates', priority: 'normal', audience: ['job_seeker'], deepLink: '/home', vars: [] },
  /** Laboura app "Interested" (switch app_jobs_and_people): a business said Interested. Never the business's name. */
  interest_from_business: { category: 'job_updates', priority: 'normal', audience: ['job_seeker'], deepLink: '/home', vars: [] },
  /** Paid interviews in the app (switch app_interviews). Never a name: the details are inside the app. */
  meeting_match: { category: 'service', priority: 'normal', audience: ['job_seeker', 'business'], deepLink: '/home', vars: [] },
  meeting_waiting: { category: 'service', priority: 'urgent', audience: ['job_seeker'], deepLink: '/home', vars: ['hours'] },
  meeting_fixed: { category: 'service', priority: 'urgent', audience: ['job_seeker', 'business'], deepLink: '/home', vars: [] },
  meeting_not_taken: { category: 'service', priority: 'normal', audience: ['business'], deepLink: '/home', vars: [] },
  /** Laboura app shop check: what staff decided on the call. */
  shop_check_ok: { category: 'service', priority: 'normal', audience: ['business'], deepLink: '/home', vars: [] },
  shop_check_not_ok: { category: 'service', priority: 'normal', audience: ['business'], deepLink: '/home', vars: [] },
  /** A business he matched with did not pass the shop check: the job is gone and he paid nothing for it. */
  match_gone: { category: 'service', priority: 'normal', audience: ['job_seeker'], deepLink: '/home', vars: [] },
  meeting_needs_times: { category: 'service', priority: 'normal', audience: ['business'], deepLink: '/home', vars: [] },
  interview_booked: { category: 'service', priority: 'urgent', audience: ['job_seeker'], deepLink: '/home', vars: ['hours'] },
  interview_reminder_tomorrow: { category: 'service', priority: 'normal', audience: ['job_seeker', 'business'], deepLink: '/home', vars: [] },
  interview_reminder_soon: { category: 'service', priority: 'normal', audience: ['job_seeker', 'business'], deepLink: '/home', vars: [] },
  /** 25 Dec 2026: the interview result was recorded (owner's link, field or office agent). Never for "did not come". */
  interview_selected: { category: 'service', priority: 'normal', audience: ['job_seeker'], deepLink: '/home', vars: [] },
  interview_not_selected: { category: 'service', priority: 'normal', audience: ['job_seeker'], deepLink: '/home', vars: [] },
  offer_check: { category: 'service', priority: 'normal', audience: ['job_seeker'], deepLink: '/home', vars: [] },
  joining_confirmed: { category: 'service', priority: 'normal', audience: ['job_seeker', 'business'], deepLink: '/home', vars: ['joiningDay'] },
  joining_moved: { category: 'service', priority: 'normal', audience: ['job_seeker', 'business'], deepLink: '/home', vars: [] },
  joining_day_check: { category: 'service', priority: 'normal', audience: ['job_seeker', 'business'], deepLink: '/home', vars: [] },
  hit_recorded: { category: 'service', priority: 'normal', audience: ['job_seeker'], deepLink: '/home', vars: [] },
  /** Customer app v3 (owner, 6 Dec 2026): "How is your new job?" on day 7 and day 30 after joining (in-app and push only). */
  job_checkin: { category: 'job_updates', priority: 'normal', audience: ['job_seeker'], deepLink: '/home', vars: ['day'] },
  guarantee_countdown: { category: 'service', priority: 'normal', audience: ['job_seeker', 'business'], deepLink: '/home', vars: ['daysLeft'] },
  refund_approved: { category: 'service', priority: 'normal', businessOwnersOnly: true, audience: ['job_seeker', 'business'], deepLink: '/home', vars: [] },
  refund_paid: { category: 'service', priority: 'normal', businessOwnersOnly: true, audience: ['job_seeker', 'business'], deepLink: '/home', vars: [] },

  // --- Business journey ---
  visit_booked: { category: 'service', priority: 'normal', audience: ['business'], deepLink: '/home', vars: ['agentFirstName', 'when'] },
  business_approved: { category: 'service', priority: 'normal', audience: ['business'], deepLink: '/home', vars: [] },
  vacancy_confirmed: { category: 'service', priority: 'normal', audience: ['business'], deepLink: '/home', vars: ['vacancyCode'] },
  candidates_shared: { category: 'service', priority: 'normal', audience: ['business'], deepLink: '/home', vars: [] },
  /** Laboura app "Interested": a job seeker who suits the vacancy said Interested. Never a name. */
  interest_from_job_seeker: { category: 'service', priority: 'normal', audience: ['business'], deepLink: '/home', vars: [] },
  /** Laboura app "Interested": both sides said it; staff call both and fix the interview. */
  interest_both: { category: 'service', priority: 'normal', audience: ['job_seeker', 'business'], deepLink: '/home', vars: [] },
  interview_result_due: { category: 'service', priority: 'normal', audience: ['business'], deepLink: '/home', vars: [] },
  selected_pay_fee: { category: 'service', priority: 'urgent', audience: ['business'], deepLink: '/home', vars: ['hours'] },
  claim_decided: { category: 'service', priority: 'normal', audience: ['business'], deepLink: '/home', vars: [] },
  replacement_found: { category: 'service', priority: 'normal', audience: ['business'], deepLink: '/home', vars: [] },
  /** Customer app v3 (owner, 6 Dec 2026): 9 AM on a day with interviews, once per business (the times are in the app). */
  interviews_today: { category: 'service', priority: 'normal', audience: ['business'], deepLink: '/home', vars: ['count'] },

  // --- Referral partner journey ---
  referral_registered: { category: 'service', priority: 'normal', audience: ['referral'], deepLink: '/home', vars: ['firstName'] },
  referral_paid: { category: 'service', priority: 'normal', audience: ['referral'], deepLink: '/home', vars: ['firstName'] },
  referral_joined: { category: 'service', priority: 'normal', audience: ['referral'], deepLink: '/home', vars: ['firstName'] },
  payout_approved: { category: 'service', priority: 'normal', audience: ['referral'], deepLink: '/home', vars: [] },
  payout_paid: { category: 'service', priority: 'normal', audience: ['referral'], deepLink: '/home', vars: [] },
  /**
   * Partner test (21 Dec 2026): the UPI ID or bank account was changed (on the details page, after the
   * app's step-up) — "not you? cancel it". At once, even at night: the person (or whoever holds the
   * phone) just did it. And when the new details start being used, after the 48-hour wait.
   */
  payout_details_changed: { category: 'service', priority: 'urgent', selfAction: true, businessOwnersOnly: true, audience: ['job_seeker', 'business', 'referral'], deepLink: '/home', vars: ['when'] },
  payout_details_active: { category: 'service', priority: 'urgent', businessOwnersOnly: true, audience: ['job_seeker', 'business', 'referral'], deepLink: '/home', vars: [] },
  /** Partner test (21 Dec 2026): Finance marked the payout failed at the bank; it is still owed (Earnings shows the amount). */
  payout_failed: { category: 'service', priority: 'normal', audience: ['referral'], deepLink: '/earnings', vars: [] },

  // --- In-app chat (owner, 21 Dec 2026): an agent answered the person's chat (src/modules/app-chat/) ---
  app_chat_reply: { category: 'service', priority: 'normal', audience: ['job_seeker', 'business', 'referral'], deepLink: '/chat', vars: [] },

  // --- Offers and promotions: only with the promotions consent (Q22) ---
  promotion: { category: 'promotions', priority: 'normal', audience: ['job_seeker', 'business', 'referral'], deepLink: '/inbox', vars: [] },
} as const satisfies Record<string, CustomerEventDefinition>;

export type CustomerEventKind = keyof typeof CUSTOMER_EVENTS;

export const CUSTOMER_EVENT_KINDS = Object.keys(CUSTOMER_EVENTS) as CustomerEventKind[];

export function isCustomerEventKind(value: string): value is CustomerEventKind {
  return Object.prototype.hasOwnProperty.call(CUSTOMER_EVENTS, value);
}

export function eventDefinition(kind: CustomerEventKind): CustomerEventDefinition {
  return CUSTOMER_EVENTS[kind];
}

/**
 * Quiet hours, IST (Q21, C18): "nothing between 9 PM and 9 AM except OTPs and
 * things the person just did themselves (e.g. a payment receipt); reminders due
 * overnight wait until 9 AM". Urgent pushes wait until 9 AM too.
 */
export const QUIET_START = '21:00';
export const QUIET_END = '09:00';
/** At most this many non-urgent pushes a day per account (Q21). */
export const DAILY_NON_URGENT_CAP = 3;

/** Android notification channels; the app creates the same ids (customer/src/push/channels.ts). */
export const ANDROID_CHANNEL_BY_CATEGORY: Record<CustomerNotificationCategory, string> = {
  service: 'service',
  job_updates: 'job-updates',
  promotions: 'promotions',
};

/** MessageLog.subjectType for push and in-app rows: never a job seeker, so never a contact attempt. */
export const CUSTOMER_MESSAGE_SUBJECT = 'customer_account';

/** CustomerInboxMessage.pushStatus values (schema comment). */
export const PUSH_STATUS = {
  none: 'none',
  queued: 'queued',
  sent: 'sent',
  failed: 'failed',
  heldQuietHours: 'held_quiet_hours',
  heldDailyCap: 'held_daily_cap',
  off: 'off',
  /**
   * Never pushed and not shown in the inbox: the profile it is about is no
   * longer the account's (number corrected, anonymised, revoked), or the consent
   * a job update or promotion needs was withdrawn before it went out.
   */
  cancelled: 'cancelled',
} as const;

/** Internal keys the server keeps in a message's `data`; never sent to the app (inbox or push). */
const INTERNAL_DATA_KEYS = ['trigger'] as const;

/** A message's `data` as the app may see it (inbox answers and push payloads). */
export function publicMessageData(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const rest = { ...(data as Record<string, unknown>) };
  for (const key of INTERNAL_DATA_KEYS) delete rest[key];
  return rest;
}

/** Phones per account that keep a push token; saving a token on a 6th drops the oldest (privacy review M5). */
export const MAX_PUSH_DEVICES_PER_ACCOUNT = 5;

/** Expo push token shape: ExponentPushToken[...] (or the newer ExpoPushToken[...]). */
export const EXPO_PUSH_TOKEN_PATTERN = /^Expo(nent)?PushToken\[[A-Za-z0-9_\-:.]{10,200}\]$/;

/** How long after sending Expo's receipts are checked (Expo suggests about 15 minutes). */
export const RECEIPT_CHECK_DELAY_MS = 15 * 60 * 1000;
/** Receipts Expo has not produced yet are asked for again, at most this many more times. */
export const RECEIPT_CHECK_MAX_RETRIES = 3;

/**
 * The push jobs use the one shared BullMQ queue every job uses (LABOURA_JOBS_QUEUE
 * in src/jobs/job-queue.ts, kept here as plain data; AGENTS.md section 9a).
 */
export const CUSTOMER_PUSH_QUEUE = 'laboura-jobs';
/** Job names on that queue (each unique; the shared worker dispatches on the name). */
export const CUSTOMER_PUSH_SEND_NOW = 'send-customer-push-now';
export const CUSTOMER_PUSH_CHECK_RECEIPTS = 'check-customer-push-receipts';

/**
 * Phones of an account that can get a push: the account is active (never one
 * being deleted or blocked), the phone has a token, is not signed out, has a
 * live sign-in (a session not ended and not expired, privacy review M5), and
 * its permission is not refused. (A null permission is allowed: SQL's NOT
 * would drop nulls, hence the OR.)
 */
export function pushableDevices(accountId: string, now: Date) {
  return {
    accountId,
    account: { status: 'active' },
    pushToken: { not: null },
    revokedAt: null,
    sessions: { some: { revokedAt: null, expiresAt: { gt: now } } },
    OR: [{ pushPermission: null }, { pushPermission: { not: 'denied' } }],
  };
}

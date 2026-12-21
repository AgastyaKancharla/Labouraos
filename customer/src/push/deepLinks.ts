/**
 * Where a tap on a notification (or an inbox row) goes. The server sends the
 * event `kind`, a `deepLink` (/home, /inbox, /settings) and the `profileId`
 * the message is about (docs/customer-app-api.md section 9). Only screens in
 * this list can be opened: a push can never send the app to an arbitrary
 * address.
 *
 * App v3 (6 Dec 2026): a message opens the exact screen it is about, by the
 * role of its profile — an offer or interview opens My jobs (job seeker) or
 * Hiring (business), a payment opens Payments (Earnings for a partner), a
 * vacancy opens that vacancy, a referral opens My referrals — not Home.
 */
import type { ProfileKind } from '@/api/types';
import { routes } from '@/navigation/routes';

export interface NotificationTarget {
  route: string;
  /** Switch Home to this profile first (one account can hold several). */
  profileId: string | null;
}

/** Server deepLink → app route. */
const ALLOWED: Record<string, string> = {
  '/home': routes.home,
  '/inbox': routes.inbox,
  '/settings': routes.settings,
  '/help': routes.help,
  '/jobs': routes.jobs,
  '/payments': routes.payments,
  '/hiring': routes.hiring,
  '/staff': routes.staff,
  '/referrals': routes.referrals,
  '/earnings': routes.earnings,
  '/me': routes.me,
  // In-app chat (21 Dec 2026): "Laboura replied to your chat".
  '/chat': routes.chat,
};

/** In-app chat (21 Dec 2026): a reply from our team opens the chat, whatever the server's generic deepLink says. */
function isChatKind(kind: string | null): boolean {
  return !!kind && /^(app_)?chat(_|$)/.test(kind.toLowerCase());
}

/** What a message is about (also the inbox filters). */
export type MessageTopic = 'jobs' | 'payments' | 'referrals' | 'vacancy' | 'staff' | 'updates';

export function topicOf(kind: string | null | undefined): MessageTopic {
  const k = (kind ?? '').toLowerCase();
  if (!k) return 'updates';
  // 21 Dec 2026: "your UPI ID / bank account changed" opens where it can be cancelled (Earnings, Payments).
  if (k.startsWith('payout_details_')) return 'payments';
  if (k.startsWith('referral_') || k.startsWith('payout_')) return 'referrals';
  if (k.startsWith('vacancy_')) return 'vacancy';
  if (k.startsWith('claim_') || k.startsWith('replacement_') || k === 'worker_left') return 'staff';
  if (k.startsWith('payment_') || k.startsWith('refund_') || k === 'fee_paid' || k.endsWith('_paid') || k === 'selected_pay_fee' || k.includes('receipt') || k.includes('invoice')) return 'payments';
  if (
    k.startsWith('interview_') ||
    k.startsWith('offer_') ||
    k.startsWith('joining_') ||
    k.startsWith('hit_') ||
    k === 'job_match' ||
    k === 'candidates_shared' ||
    k === 'guarantee_started' ||
    k === 'guarantee_countdown' ||
    k === 'new_job_check'
  ) {
    return 'jobs';
  }
  return 'updates';
}

function routeFor(topic: MessageTopic, role: ProfileKind | null, data: Record<string, unknown> | null | undefined): string | null {
  switch (topic) {
    case 'jobs':
      if (role === 'job_seeker') return typeof data?.interviewId === 'string' ? `${routes.jobs}?entry=${encodeURIComponent(data.interviewId)}` : routes.jobs;
      if (role === 'business') return routes.hiring;
      return role ? routes.home : null;
    case 'payments':
      if (role === 'referral_partner') return routes.earnings;
      return role ? routes.payments : null;
    case 'referrals':
      if (role === 'referral_partner') return routes.referrals;
      return role ? routes.payments : null;
    case 'vacancy':
      if (role !== 'business') return role ? routes.home : null;
      return typeof data?.vacancyId === 'string' ? routes.vacancyView(data.vacancyId) : routes.hiring;
    case 'staff':
      return role === 'business' ? routes.staff : role ? routes.home : null;
    default:
      return null;
  }
}

/** Event kind → route, for messages that carry no (or an unknown) deepLink and whose role is not known. */
const BY_KIND: Record<string, string> = {
  promotion: routes.inbox,
  vacancy_confirmed: routes.home,
  visit_booked: routes.home,
  interview_booked: routes.home,
  payment_confirmed: routes.home,
  fee_paid: routes.home,
  refund_approved: routes.home,
  refund_paid: routes.home,
  payout_approved: routes.home,
  payout_paid: routes.home,
  payout_failed: routes.earnings,
  signup_reminder: routes.home,
};

/**
 * @param role the kind of profile the message is about (from the account's
 * profiles), when known: then the message opens its own screen.
 */
export function targetFor(data: Record<string, unknown> | null | undefined, role: ProfileKind | null = null): NotificationTarget {
  const deepLink = typeof data?.deepLink === 'string' ? data.deepLink : null;
  const kind = typeof data?.kind === 'string' ? data.kind : null;
  const profileId = typeof data?.profileId === 'string' && data.profileId ? data.profileId : null;
  if (isChatKind(kind)) return { route: routes.chat, profileId };
  // A specific screen beats the server's generic /home.
  const specific = kind ? routeFor(topicOf(kind), role, data) : null;
  const linked = deepLink && ALLOWED[deepLink];
  const route = (linked && linked !== routes.home ? linked : null) || specific || linked || (kind && BY_KIND[kind]) || routes.inbox;
  return { route, profileId };
}

import { useQueries, useQuery } from '@tanstack/react-query';
import { sessionStore } from '../auth/session';
import { api } from '../lib/api/client';
import type { BadgeSource, SidebarConfig } from './types';

/**
 * Where the numbers on the sidebar badges come from. A source with no
 * fetcher shows no badge. Add one when the endpoint exists — each fetcher
 * returns the count to show (0 hides the badge).
 */
/** The call-quality board's URL for the signed-in role (the Quality Auditor's is under /quality, 9 Dec 2026). */
function qualityBoardUrl(role: string | undefined): string {
  if (role === 'quality_auditor') return '/quality/board';
  return role === 'manager' ? '/manager/quality' : '/team-lead/quality';
}

/** The App chats badge number from GET /app-chat/unread, whichever field the server names it (21 Dec 2026). */
export function appChatUnreadFrom(input: unknown): number {
  if (typeof input === 'number') return input;
  if (typeof input !== 'object' || input === null) return 0;
  const raw = input as Record<string, unknown>;
  for (const key of ['conversations', 'count', 'unread', 'waiting', 'total']) {
    const v = raw[key];
    if (typeof v === 'number') return v;
  }
  return 0;
}
/** What the Team Lead's Approvals badge adds up (each is also the count on its tab). */
export const TL_APPROVAL_SOURCES: readonly BadgeSource[] = ['requests-open', 'registrations-to-check', 'visit-proof-to-check', 'login-codes', 'review-flags'];

const FETCHERS: Partial<Record<BadgeSource, () => Promise<number>>> = {
  // Login code requests plus red password reset requests waiting for this senior.
  'login-codes': async () => {
    const [codes, resets] = await Promise.all([
      api.get<unknown[]>('/login-codes/pending'),
      api.get<unknown[]>('/password-resets/pending').catch(() => [] as unknown[]),
    ]);
    return codes.length + resets.length;
  },
  'review-flags': async () => (await api.get<unknown[]>('/review-flags', { query: { status: 'open' } })).length,
  'refunds-due': async () => (await api.get<unknown[]>('/refunds/due')).length,
  // S10 (5 Dec 2026): Finance's Refunds — owed by the rules and not raised yet, plus approved and
  // waiting to be paid (and failed at the bank); not the ones with the CEO.
  'finance-refunds-open': async () =>
    (await api.get<{ rows: { state: string; approval: string }[] }>('/finance/refunds')).rows.filter((r) => r.approval !== 'with_ceo' && ['due', 'to_pay', 'failed'].includes(r.state)).length,
  // Requests waiting for this Team Lead or Manager (GET /requests/waiting, scoped by the reporting line).
  'requests-open': async () => (await api.get<unknown[]>('/requests/waiting')).length,
  // Team Lead sidebar (GET /team-lead/*, Team Leads only).
  // Audits left this week (target minus done, never below 0), for the Team Lead's team or the Manager's tree. Nothing is picked for them.
  'calls-to-review': async () =>
    (await api.get<{ summary: { auditsLeft: number } }>(qualityBoardUrl(sessionStore.get()?.staff.role))).summary.auditsLeft,
  'registrations-to-check': async () => (await api.get<{ summary: { toCheck: number } }>('/team-lead/registrations')).summary.toCheck,
  // 5 Dec (M-2): every unchecked flagged visit of the last 30 days, not only today's.
  'visit-proof-to-check': async () => {
    const summary = (await api.get<{ summary: { toCheck: number; toCheckAllDays?: number } }>('/team-lead/visits')).summary;
    return summary.toCheckAllDays ?? summary.toCheck;
  },
  // Finance sidebar (GET /finance/counts, Finance and CEO only).
  'bank-credits-unmatched': async () => (await financeCounts()).bankCreditsUnmatched,
  'invoices-unpaid': async () => (await financeCounts()).invoicesUnpaid,
  'payouts-due': async () => (await financeCounts()).payoutsDue,
  'expenses-to-approve': async () => (await financeCounts()).expensesToApprove,
  // CEO › Interviews (GET /ceo/nav-counts, CEO only): interviews whose slot is today.
  'interviews-today': async () => (await api.get<{ interviewsToday: number }>('/ceo/nav-counts')).interviewsToday,
  // CEO and Manager › Call Center: missed calls waiting to be returned (the Manager's own tree).
  'callbacks-waiting': async () =>
    sessionStore.get()?.staff.role === 'manager'
      ? (await api.get<{ callbacksWaiting: number }>('/manager/nav-counts')).callbacksWaiting
      : (await api.get<{ callbacksWaiting: number }>('/ceo/nav-counts')).callbacksWaiting,
  // WhatsApp (owner decision 1 Dec): chats waiting for an answer. A call agent counts the
  // open chats he can see (his own and the unassigned); seniors get their scope's total.
  // WhatsApp inbox v2 (18 Dec 2026): unread messages from GET /whatsapp/unread; the waiting count below
  // is the fallback while the server has no such endpoint (404) or it fails.
  'whatsapp-waiting': async () => {
    try {
      // 21 Dec 2026: count people (open chats with unread messages), not messages; one person sending 3 messages is 1.
      const unread = await api.get<{ conversations: number }>('/whatsapp/unread');
      if (typeof unread.conversations === 'number') return unread.conversations;
    } catch {
      // Fall back to the waiting count.
    }
    if (sessionStore.get()?.staff.role === 'call_agent') {
      const res = await api.get<{ rows: Array<{ waitingSince: string | null }> }>('/whatsapp/conversations', { query: { status: 'open' } });
      return res.rows.filter((r) => r.waitingSince).length;
    }
    return (await api.get<{ waiting: number }>('/whatsapp/overview')).waiting;
  },
  // App chats (owner, 21 Dec 2026): chats from the Laboura app waiting for a person, in the viewer's scope
  // (GET /app-chat/unread). The field name is read leniently: a bare number, or conversations / count / unread / waiting / total.
  'app-chat-unread': async () => appChatUnreadFrom(await api.get<unknown>('/app-chat/unread')),
  // Team Lead redesign (21 Dec 2026): everything waiting for the Team Lead on the Approvals page, added up
  // (requests, ID checks, visit proof, login codes and resets, flags). A part that fails counts as 0.
  'tl-approvals': async () => {
    const parts = await Promise.allSettled(TL_APPROVAL_SOURCES.map((source) => FETCHERS[source]!()));
    return parts.reduce((sum, part) => sum + (part.status === 'fulfilled' ? part.value : 0), 0);
  },
  // "My quality" (a call agent, 9 Dec 2026): reviews of his calls he has not opened, and unread chat messages.
  'my-quality-new': async () => {
    const { summary } = await api.get<{ summary: { newCount: number; unreadMessages: number } }>('/me/quality', { query: { summary: '1' } });
    return summary.newCount + summary.unreadMessages;
  },
};

interface FinanceCounts {
  bankCreditsUnmatched: number;
  invoicesUnpaid: number;
  payoutsDue: number;
  expensesToApprove: number;
}

/** One request serves the four Finance badges refreshed together. */
let financeCountsInFlight: { at: number; promise: Promise<FinanceCounts> } | null = null;
function financeCounts(): Promise<FinanceCounts> {
  const now = Date.now();
  if (!financeCountsInFlight || now - financeCountsInFlight.at > 5_000) {
    financeCountsInFlight = { at: now, promise: api.get<FinanceCounts>('/finance/counts') };
  }
  return financeCountsInFlight.promise;
}

/** Every 90 seconds (was 60): the badges poll from every screen of every senior (CEO browser test 5 Dec). */
export const BADGE_REFRESH_MS = 90_000;

export function badgeQueryKey(source: BadgeSource) {
  return ['nav-badge', source] as const;
}

/** The one definition of a badge's request, so the sidebar and a home page share it (same key, one request). */
function badgeQueryOptions(source: BadgeSource) {
  return {
    queryKey: badgeQueryKey(source),
    queryFn: FETCHERS[source] as () => Promise<number>,
    refetchInterval: BADGE_REFRESH_MS,
    staleTime: 30_000,
    retry: false,
  };
}

/**
 * One badge's number for a screen's own use (the Team Lead home, 12 Dec 2026). It shares the sidebar's
 * query key, so the sidebar and the screen make one request between them. `null` while it loads and when
 * the request fails, so the screen can hide the row instead of showing a wrong number.
 */
export function useBadgeCount(source: BadgeSource): number | null {
  const query = useQuery({ ...badgeQueryOptions(source), enabled: !!FETCHERS[source] });
  return typeof query.data === 'number' ? query.data : null;
}

/** Counts for every badge in a sidebar, refreshed every 90 seconds. */
export function useNavBadgeCounts(sidebar: SidebarConfig | undefined): Partial<Record<BadgeSource, number>> {
  const sources = Array.from(
    new Set(
      [...(sidebar?.sections ?? []).flatMap((s) => s.items).map((i) => i.badge?.source), ...(sidebar?.bottomBar ?? []).map((i) => i.badge)]
        .filter((s): s is BadgeSource => !!s && !!FETCHERS[s]),
    ),
  );
  const results = useQueries({
    queries: sources.map(badgeQueryOptions),
  });
  const counts: Partial<Record<BadgeSource, number>> = {};
  sources.forEach((source, i) => {
    const data = results[i]?.data;
    if (typeof data === 'number') counts[source] = data;
  });
  return counts;
}

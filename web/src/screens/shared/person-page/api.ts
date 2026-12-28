import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';

/** GET /person-timeline/...: one person's timeline, newest first. Amounts only ever come for the CEO. */
export type TimelineFilter = 'all' | 'talk' | 'money' | 'jobs' | 'changes' | 'milestones' | 'calls' | 'chats' | 'links' | 'payments';
export const FILTERS: ReadonlyArray<{ id: TimelineFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'calls', label: 'Calls' },
  { id: 'chats', label: 'Chats' },
  { id: 'links', label: 'Links' },
  { id: 'payments', label: 'Payments' },
];

export type TimelineEvent =
  | { kind: 'message'; id: string; at: string; direction: 'in' | 'out'; by: 'customer' | 'staff' | 'bot' | 'automatic'; staffName: string | null; text: string; templateName: string | null; media: string | null; status: string; failed: boolean }
  | { kind: 'sent'; id: string; at: string; channel: string; template: string; status: string; times: number }
  | { kind: 'call'; id: string; at: string; direction: 'in' | 'out'; answered: boolean; durationSec: number | null; staffName: string | null; recording: boolean; outcome: string | null; ownPhone: boolean }
  | { kind: 'missed'; id: string; at: string; rings: number; firstAt: string; status: string; staffName: string | null; calledBackAt: string | null }
  | { kind: 'call_request'; id: string; at: string; status: string; note: string; staffName: string | null; reachedAt: string | null }
  | { kind: 'outcome'; id: string; at: string; label: string; staffName: string | null; note: string | null; followUpAt: string | null }
  | { kind: 'link'; id: string; at: string; purpose: string; label: string; staffName: string | null; copied: boolean; state: 'finished' | 'opened' | 'sent' | 'expired' | 'cancelled'; opened: boolean; openedAt: string | null; finished: boolean; finishedAt: string | null }
  | { kind: 'payment'; id: string; at: string; type: string; label: string; state: 'received' | 'waiting' | 'failed'; amountPaise?: number }
  | { kind: 'status'; id: string; at: string; from: string | null; to: string; reason: string | null; staffName: string | null }
  | { kind: 'interview'; id: string; at: string; with: string; status: string; slotAt: string; staffName: string | null }
  | { kind: 'match'; id: string; at: string; with: string; staffName: string | null }
  | { kind: 'registered'; id: string; at: string; staffName: string | null; code: string | null }
  | { kind: 'change'; id: string; at: string; staffName: string | null; changes: Array<{ field: string; label: string; from: string | null; to: string | null }> };

export interface TimelineHeader {
  kind: 'job_seeker' | 'business' | 'phone';
  id: string | null;
  code: string | null;
  name: string | null;
  phone: string | null;
  trade: string | null;
  area: string | null;
  status: string | null;
  stage: { label: string; consented: boolean | null; paid99: boolean | null; paid499: boolean | null; agreementSigned: boolean | null } | null;
  owner: { id: string; name: string } | null;
  lastContactAt: string | null;
  lastContactVia: 'call' | 'chat' | 'missed' | null;
  chat: { id: string | null; with: string | null; readable: boolean } | null;
  registeredAs: { kind: 'job_seeker' | 'business'; id: string; code: string; name: string } | null;
  details: Array<{ label: string; value: string }>;
  seesMoney: boolean;
}

export interface TimelinePage {
  header: TimelineHeader;
  filter: TimelineFilter;
  events: TimelineEvent[];
  hasMore: boolean;
  nextCursor: string | null;
}

export type PersonTarget = { kind: 'job_seeker' | 'business'; id: string } | { kind: 'phone'; phone: string };

export const timelineKey = (target: PersonTarget, filter: TimelineFilter) => ['person-timeline', target, filter] as const;

function path(target: PersonTarget): { url: string; query: Record<string, string> } {
  if (target.kind === 'phone') return { url: '/person-timeline/phone', query: { phone: target.phone } };
  return { url: `/person-timeline/${target.kind === 'job_seeker' ? 'job-seekers' : 'businesses'}/${encodeURIComponent(target.id)}`, query: {} };
}

export function useTimeline(target: PersonTarget, filter: TimelineFilter) {
  const { url, query } = path(target);
  return useInfiniteQuery({
    queryKey: timelineKey(target, filter),
    queryFn: ({ pageParam }) => api.get<TimelinePage>(url, { query: { ...query, filter, ...(pageParam ? { cursor: pageParam } : {}) } }),
    initialPageParam: '' as string,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 30_000,
    retry: false,
  });
}

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';

export type InboxTab = 'todo' | 'waiting' | 'done' | 'pile';

export interface InboxRow {
  id: string;
  phone: string;
  name: string | null;
  state: string;
  kind: string;
  needsReply: boolean;
  needsCall: boolean;
  waitingSince: string | null;
  lastEventAt: string | null;
  missedRings: number;
  subjectType: string | null;
  business: boolean;
  paid: boolean;
  answeredOnWhatsApp: boolean;
  owner: { id: string; name: string } | null;
}

export interface InboxListAnswer {
  rows: InboxRow[];
  nextCursor: string | null;
  counts?: Record<InboxTab, number>;
}

export type TimelineEvent =
  | { kind: 'message'; id: string; at: string; direction: 'in' | 'out'; by: 'customer' | 'person' | 'bot' | 'auto'; staffName: string | null; text: string; media: string | null; status: string; failed: boolean }
  | { kind: 'missed_ring'; id: string; at: string; callbackTaskId: string; status: string; staffName: string | null }
  | { kind: 'call'; id: string; at: string; direction: 'inbound' | 'outbound'; answered: boolean; durationSec: number | null; staffName: string | null; callRecordId: string; hasRecording: boolean }
  | { kind: 'outcome'; id: string; at: string; code: string; label: string; staffName: string | null; note: string | null };

export interface InboxItemAnswer {
  item: InboxRow & { conversationId: string | null; subjectId: string | null; windowOpen: boolean; openCallbackTaskId: string | null };
  timeline: TimelineEvent[];
  hasMore: boolean;
  olderBefore: string | null;
  others: Array<{ staffId: string; name: string }>;
}

export const inboxKeys = {
  all: ['inbox'] as const,
  config: ['inbox', 'config'] as const,
  list: (tab: InboxTab) => ['inbox', 'list', tab] as const,
  item: (id: string) => ['inbox', 'item', id] as const,
};

/** Is the screen on for me, and the items mode (GET /inbox/config). */
export function useInboxConfig() {
  return useQuery({ queryKey: inboxKeys.config, queryFn: () => api.get<{ screen: boolean; items: string }>('/inbox/config'), staleTime: 15_000 });
}

/** 30 rows a page; the list refreshes every 15 seconds as a fallback to the live events. */
export function useInboxList(tab: InboxTab) {
  return useInfiniteQuery({
    queryKey: inboxKeys.list(tab),
    initialPageParam: '',
    queryFn: ({ pageParam }) => api.get<InboxListAnswer>(`/inbox/my?tab=${tab}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 15_000,
  });
}

export function useInboxItem(id: string | null) {
  return useQuery({
    queryKey: inboxKeys.item(id ?? ''),
    queryFn: () => api.get<InboxItemAnswer>(`/inbox/items/${encodeURIComponent(id as string)}`),
    enabled: Boolean(id),
    refetchInterval: 15_000,
  });
}

export function fetchOlder(id: string, before: string) {
  return api.get<InboxItemAnswer>(`/inbox/items/${encodeURIComponent(id)}?before=${encodeURIComponent(before)}`);
}

export function useTake() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<{ taken: boolean }>(`/inbox/items/${encodeURIComponent(id)}/take`, {}),
    onSettled: () => void qc.invalidateQueries({ queryKey: inboxKeys.all }),
  });
}

export function postPresence(id: string) {
  return api.post<{ others: Array<{ staffId: string; name: string }> }>(`/inbox/items/${encodeURIComponent(id)}/presence`, {});
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';

/** GET /call-requests: people a chat handler asked the call team to ring and nobody has reached yet. No rupees. */
export interface CallRequestRow {
  id: string;
  conversationId: string;
  subjectType: 'job_seeker' | 'business' | 'referral' | null;
  subjectId: string | null;
  code: string | null;
  name: string;
  /** "Registered and paid", "Registered, not paid", "New person, not registered"… */
  stage: string;
  maskedPhone: string;
  note: string;
  askedBy: { id: string; name: string };
  requestedAt: string;
  waitingMinutes: number;
  rings: number;
  lastChatLine: string;
  lastContactAt: string | null;
}

export const callRequestKeys = { list: ['call-requests'] as const };

export function useCallRequests() {
  return useQuery({
    queryKey: callRequestKeys.list,
    queryFn: () => api.get<{ total: number; rows: CallRequestRow[] }>('/call-requests'),
    refetchInterval: 30_000,
  });
}

export type DialResult =
  | { known: true; subjectType: 'job_seeker' | 'business' | 'referral'; subjectId: string; matches: number }
  | { known: false; callRecordId: string; callCode: string; prefill: string };

export function useCallRequestCall() {
  return useMutation({ mutationFn: (id: string) => api.post<DialResult>(`/call-requests/${encodeURIComponent(id)}/call`, {}) });
}

/** "Ask call team to ring" from a chat. */
export function useAskCallTeam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (conversationId: string) => api.post<{ id: string; alreadyAsked: boolean; requestedAt: string }>('/call-requests', { conversationId }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: callRequestKeys.list }),
  });
}

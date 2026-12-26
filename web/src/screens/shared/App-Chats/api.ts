import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';

export type ChatView = 'waiting' | 'assistant' | 'closed';
export type ChatKind = 'job_seeker' | 'business' | 'referral';

export interface ChatRow {
  id: string;
  status: 'assistant' | 'waiting' | 'with_staff' | 'closed';
  kind: ChatKind | null;
  person: { code: string; name: string } | null;
  topic: string | null;
  reason: string | null;
  summary: string | null;
  waitingSince: string | null;
  lastMessageAt: string;
  createdAt: string;
  assignedTo: { id: string; name: string } | null;
}
export interface ChatListRow extends ChatRow {
  last: { sender: string; text: string } | null;
}
export interface Chat extends ChatRow {
  mine: boolean;
  messages: { id: string; sender: 'customer' | 'assistant' | 'staff'; text: string; at: string; reported: boolean; staffName: string | null }[];
}
export interface ChatNumbers {
  days: number;
  waiting: number;
  chats: number;
  solvedByAssistant: number;
  handedOver: number;
  answeredByTeam: number;
  middleWaitMinutes: number | null;
  topics: { key: string; n: number }[];
  reasons: { key: string; n: number }[];
  kinds: { key: string; n: number }[];
  reported: { id: string; chatId: string; text: string; reportedAt: string }[];
}

export const useChats = (view: ChatView) =>
  useQuery({ queryKey: ['app-chats', view], queryFn: () => api.get<{ teamOpen: boolean; chats: ChatListRow[] }>('/app-chats', { query: { view } }), refetchInterval: 10_000 });

export const useChat = (id: string | null) =>
  useQuery({ queryKey: ['app-chat', id], queryFn: () => api.get<Chat>(`/app-chats/${encodeURIComponent(id!)}`), enabled: id !== null, refetchInterval: 5_000 });

export const useChatNumbers = (days: number, on: boolean) =>
  useQuery({ queryKey: ['app-chat-numbers', days], queryFn: () => api.get<ChatNumbers>('/app-chats/numbers', { query: { days: String(days) } }), enabled: on });

export function useChatAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action, body }: { id: string; action: 'take' | 'reply' | 'close'; body?: Record<string, unknown> }) => api.post<Chat>(`/app-chats/${encodeURIComponent(id)}/${action}`, body ?? {}),
    onSuccess: (chat) => {
      client.setQueryData(['app-chat', chat.id], chat);
      void client.invalidateQueries({ queryKey: ['app-chats'] });
    },
  });
}

export const TOPIC_LABEL: Record<string, string> = {
  sign_up: 'Sign-up', log_in: 'Log in and PIN', jobs: 'Jobs', hiring: 'Hiring people', interview: 'Interview', id_check: 'ID check', payment: 'Payment', refund: 'Refund',
  referral: 'Referrals', my_details: 'Changing details', safety: 'Safety or a complaint', app_problem: 'App not working', other: 'Something else',
};
export const REASON_LABEL: Record<string, string> = {
  asked: 'Asked for a person', unsure: 'The assistant was not sure', money: 'About money', angry: 'Upset, or a complaint', assistant_off: 'The assistant did not answer',
};
export const KIND_LABEL: Record<string, string> = { job_seeker: 'Job seeker', business: 'Business', referral: 'Referral partner', none: 'Not registered yet' };

/** "4 min", "2 h 5 min", "3 days". */
export function waitWords(since: string, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `${Math.floor(minutes / 1440)} days`;
}

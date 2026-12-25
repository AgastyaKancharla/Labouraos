import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthProvider';
import { defaultPushApi, type PushApi } from './pushApi';

/** The inbox's query key (shared by the inbox, the push bridge and the bell's badge). */
export const INBOX_QUERY_KEY = ['push', 'inbox'] as const;

/** Unread count for the badge on the bell (app v3: shown in the header on every main screen). */
export function useUnreadCount(api: PushApi = defaultPushApi()): number {
  const { status } = useAuth();
  const { data } = useQuery({
    queryKey: [...INBOX_QUERY_KEY, 'unread'],
    queryFn: () => api.inbox(null, 1),
    staleTime: 60_000,
    enabled: status === 'signed_in',
  });
  return data?.unreadCount ?? 0;
}

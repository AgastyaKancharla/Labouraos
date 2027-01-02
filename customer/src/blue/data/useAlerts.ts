import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ProfileKind } from '@/api/types';
import { defaultPushApi, type InboxMessage, type InboxPage, type NotificationSettings, type PushApi } from '@/push/pushApi';
import { INBOX_QUERY_KEY } from '@/push/unread';
import { t } from '../i18n';
import { alertScreen, type AlertPage } from './alertScreen';
import { asLoad, toLoad, useAct, type Act, type Load } from './core';

export interface Alert {
  id: string;
  kind: string;
  /** In the person's language when the app knows the sentence; else as our server wrote it (English). */
  title: string;
  body: string;
  at: string;
  read: boolean;
  page: AlertPage;
  profileId: string | null;
}

export const toAlert = (m: InboxMessage, role: ProfileKind | null): Alert => ({ id: m.id, kind: m.kind, title: t(m.title), body: t(m.body), at: m.createdAt, read: m.readAt !== null, page: alertScreen(m.kind, role, m.data), profileId: m.profileId });

/** The alerts (J48, B40, R18). Opening the page reads nothing by itself: `read(id)` when a row is tapped, or `readAll`. */
export function useAlerts(role: ProfileKind | null, push: PushApi = defaultPushApi()): Load<Alert[]> & { unread: number; more: { has: boolean; loading: boolean; load: () => void }; read: (id: string) => void; readAll: Act<[], void> } {
  const client = useQueryClient();
  const query = useInfiniteQuery({ queryKey: [...INBOX_QUERY_KEY, 'list'], queryFn: ({ pageParam }) => push.inbox(pageParam, 20), initialPageParam: null as string | null, getNextPageParam: (last: InboxPage) => last.nextCursor });
  const again = () => void client.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
  const readOne = useMutation({ mutationFn: (id: string) => push.markRead(id), onSettled: again });
  return {
    ...toLoad(query, (data) => data.pages.flatMap((page) => page.items).map((m) => toAlert(m, role))),
    unread: query.data?.pages[0]?.unreadCount ?? 0,
    more: { has: query.hasNextPage, loading: query.isFetchingNextPage, load: () => void (query.hasNextPage && !query.isFetching && query.fetchNextPage()) },
    read: (id) => readOne.mutate(id),
    readAll: useAct(async () => push.markAllRead(), { after: again }),
  };
}

/** The switches of H13. Service messages cannot be switched off (`serviceLocked`). */
export function useAlertSettings(push: PushApi = defaultPushApi()): Load<NotificationSettings> & { set: Act<[change: Partial<Pick<NotificationSettings, 'jobUpdates' | 'promotions'>>], NotificationSettings> } {
  const client = useQueryClient();
  const queryKey = ['push', 'settings'];
  return {
    ...asLoad<NotificationSettings>(useQuery({ queryKey, queryFn: () => push.settings() })),
    set: useAct(async (change: Partial<Pick<NotificationSettings, 'jobUpdates' | 'promotions'>>) => {
      const next = await push.updateSettings(change);
      client.setQueryData(queryKey, next);
      return next;
    }),
  };
}

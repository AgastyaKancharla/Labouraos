import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sessionStore } from '../auth/session';
import { useT } from '../i18n/I18nProvider';
import { api } from '../lib/api/client';
import { formatDateTimeIST } from '../lib/format/date';
import { useLiveEvent } from '../lib/live/liveChannel';
import type { PortalKey } from './index';

/**
 * Items for the notification bell in the top bar (designs: "Notifications ·
 * 8 new" popover), from `GET /notifications/bell` (Phase 21 Task 6). Every
 * portal's bell fills in from here. It reloads at once when the live channel
 * says one of the person's notifications opened or cleared, and every 30
 * seconds anyway (changes made by the background worker arrive that way). Each item
 * links to the screen where its work is done; done items show struck through
 * with who did them.
 */
export interface NotificationItem {
  id: string;
  title: string;
  detail?: string;
  /** "Money · 2 days" */
  meta?: string;
  /** In-app path to open. */
  to?: string;
  /** 'open' items count toward the badge; 'cleared' ones show struck through. */
  state: 'open' | 'cleared';
  /** 1 Dec: which tab — To do (asks you to act) or For your info. */
  category?: 'todo' | 'info';
  /** The To-do's button ("Reply on WhatsApp"); null for info. */
  action?: string | null;
  /** Grouping key: same kind together. */
  kind?: string;
  /** Not yet seen (bold). */
  unseen?: boolean;
}

/** One notification as the API sends it. */
export interface ApiNotification {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  subjectType: string;
  subjectId: string;
  status: 'open' | 'cleared';
  category?: 'todo' | 'info';
  action?: string | null;
  seen: boolean;
  createdAt: string;
  seenAt: string | null;
  clearedAt: string | null;
  clearedReason: string | null;
  clearedBy: { id: string; code: string; name: string; role: string } | null;
}

export interface NotificationBellData {
  /** The test setup: what the "TEST SITE" strip on every staff screen says, truthfully about real vendors (B17). Null on the live system. */
  testSite?: { level: 'pretend' | 'safety_list' | 'real'; text: string } | null;
  openCount: number;
  unseenCount: number;
  /** 1 Dec: per tab, and the red badge (To-dos waiting + info not seen yet). */
  todoCount?: number;
  infoCount?: number;
  badgeCount?: number;
  latest: ApiNotification[];
  doneToday: ApiNotification[];
  asOf: string;
}

export const NOTIFICATIONS_POLL_MS = 30_000;
export const notificationKeys = {
  all: ['notifications'] as const,
  bell: ['notifications', 'bell'] as const,
};

export function toBellItems(data: NotificationBellData | undefined, doneBy: (name: string | null) => string): NotificationItem[] {
  if (!data) return [];
  const open = data.latest.map<NotificationItem>((n) => ({
    id: n.id,
    title: n.title,
    detail: n.body ?? undefined,
    meta: formatDateTimeIST(n.createdAt),
    to: n.link ?? undefined,
    state: 'open',
    category: n.category ?? 'todo',
    action: n.action ?? null,
    kind: n.kind,
    unseen: !n.seen,
  }));
  const done = data.doneToday.map<NotificationItem>((n) => ({
    id: n.id,
    title: n.title,
    detail: doneBy(n.clearedBy?.name ?? null),
    meta: n.clearedAt ? formatDateTimeIST(n.clearedAt) : undefined,
    to: n.link ?? undefined,
    state: 'cleared',
    category: n.category ?? 'todo',
    kind: n.kind,
  }));
  return [...open, ...done];
}

/** `GET /notifications/bell`, shared by the top-bar bell and the Home notifications block. */
export function useBellQuery(portal: PortalKey) {
  const signedIn = sessionStore.token() !== null;
  const enabled = portal !== 'public' && signedIn;
  const bell = useQuery({
    queryKey: notificationKeys.bell,
    queryFn: () => api.get<NotificationBellData>('/notifications/bell'),
    enabled,
    refetchInterval: NOTIFICATIONS_POLL_MS,
    refetchIntervalInBackground: false,
  });
  return { bell, enabled };
}

export type DoneReason = 'handled' | 'not_needed' | 'someone_else';

export function usePortalNotifications(portal: PortalKey): {
  items: NotificationItem[];
  count: number;
  /** 1 Dec: the real totals per tab (the list holds only the latest of each). */
  totals?: { todo: number; info: number };
  onOpen?: () => void;
  onDone?: (id: string, reason?: DoneReason) => void;
} {
  const t = useT();
  const queryClient = useQueryClient();
  const { bell, enabled } = useBellQuery(portal);
  const seen = useMutation({
    // 1 Dec: opening the bell only marks them seen; "Got it" clears an info item.
    mutationFn: () => api.post<{ seen: number; cleared: number }>('/notifications/seen', { clear: false }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });
  useLiveEvent('notification', () => {
    if (enabled) void queryClient.invalidateQueries({ queryKey: notificationKeys.bell });
  });
  const done = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: DoneReason }) => api.post(`/notifications/${encodeURIComponent(id)}/done`, reason ? { reason } : {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });
  const { mutate } = seen;
  const unseen = bell.data?.unseenCount ?? 0;
  const onOpen = useCallback(() => {
    if (unseen > 0) mutate();
  }, [unseen, mutate]);
  return {
    items: toBellItems(bell.data, (name) => (name ? t('common.notificationDoneBy', { name }) : t('common.notificationClearedItself'))),
    count: bell.data?.badgeCount ?? bell.data?.openCount ?? 0,
    totals: bell.data?.todoCount !== undefined && bell.data?.infoCount !== undefined ? { todo: bell.data.todoCount, info: bell.data.infoCount } : undefined,
    onOpen: enabled ? onOpen : undefined,
    onDone: enabled ? (id: string, reason?: DoneReason) => done.mutate({ id, reason }) : undefined,
  };
}

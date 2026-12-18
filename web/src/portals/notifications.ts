import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sessionStore } from '../auth/session';
import { useT } from '../i18n/I18nProvider';
import { api } from '../lib/api/client';
import { formatDateTimeIST } from '../lib/format/date';
import { useLiveEvent } from '../lib/live/liveChannel';
import { useCeoNeedsYou, type NeedLevel } from '../screens/ceo/_kit/needsYou';
import { portalByKey, screenPath, type PortalKey } from './index';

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
  /**
   * 18 Dec 2026: a CEO "Needs you" row (moved here from the top of the Command Center): a live count, not a stored
   * notification, so it has no Done; it goes away by itself when its count reaches zero. Shown above the To-dos.
   */
  pinned?: boolean;
  /** For a pinned row: how urgent (red, amber, grey), shown as the dot's colour. */
  level?: NeedLevel;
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

/** The CEO's "Needs you" rows as bell items: pinned, To-do, each opening the CEO screen that handles it. */
export function toNeedsYouItems(rows: { key: string; level: NeedLevel; text: string; screen: string }[]): NotificationItem[] {
  if (rows.length === 0) return [];
  const ceo = portalByKey('ceo');
  return rows.map((row) => ({
    id: `needs-you-${row.key}`,
    title: row.text,
    to: screenPath(ceo, row.screen),
    state: 'open',
    category: 'todo',
    action: null,
    // Its own kind each, so three rows never fold into "and 2 more like it".
    kind: `needs-you-${row.key}`,
    pinned: true,
    level: row.level,
  }));
}

/**
 * How many "Needs you" rows add to the red badge: one per row, except a row whose work the bell already counts
 * one by one (an open notification of a kind it covers, e.g. a `refund_needs_ceo` bell for "refunds waiting").
 */
export function needsYouBadge(rows: { covers: string[] }[], data: NotificationBellData | undefined): number {
  const open = new Set((data?.latest ?? []).filter((n) => n.status === 'open' && (n.category ?? 'todo') === 'todo').map((n) => n.kind));
  return rows.filter((row) => !row.covers.some((kind) => open.has(kind))).length;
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
  // 18 Dec 2026 (owner): the CEO's "Needs you" lives in the bell, above the To-dos.
  const needs = useCeoNeedsYou(portal === 'ceo' && enabled);
  const pinned = toNeedsYouItems(needs.rows);
  const extra = needsYouBadge(needs.rows, bell.data);
  return {
    items: [...pinned, ...toBellItems(bell.data, (name) => (name ? t('common.notificationDoneBy', { name }) : t('common.notificationClearedItself')))],
    count: (bell.data?.badgeCount ?? bell.data?.openCount ?? 0) + extra,
    totals: bell.data?.todoCount !== undefined && bell.data?.infoCount !== undefined ? { todo: bell.data.todoCount + extra, info: bell.data.infoCount } : undefined,
    onOpen: enabled ? onOpen : undefined,
    onDone: enabled ? (id: string, reason?: DoneReason) => done.mutate({ id, reason }) : undefined,
  };
}

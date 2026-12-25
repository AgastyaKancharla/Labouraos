/**
 * The in-app inbox (route /inbox, docs/customer-app-api.md section 9): every
 * notification, newest first, unread ones marked, tap to open (and mark read),
 * "Mark all as read", older pages on request.
 *
 * App v3 (6 Dec 2026): filters (All · Jobs and interviews · Payments ·
 * Updates), the profile a message is about when the account has more than
 * one, repeats of the same message grouped ("3 more like this"), and a tap
 * opens the exact screen (an offer → My jobs, a payment → Payments). The
 * notification switches moved to Me → Settings.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppHeader, Button, Card, EmptyState, ErrorState, IconTile, LoadingState, Screen, StatusChip, Text } from '@/components';
import { useAuth } from '@/auth/AuthProvider';
import { useI18n, type Language, type MessageKey } from '@/i18n';
import { useNow } from '@/lib/useNow';
import { routes } from '@/navigation/routes';
import { accents, colors, space } from '@/theme';
import { targetFor, topicOf } from './deepLinks';
import { notificationStyle } from './notificationStyle';
import { INBOX_QUERY_KEY } from './PushBridge';
import { defaultPushApi, type InboxMessage, type NotificationSettings, type PushApi } from './pushApi';
import { pushText } from './strings';

const SETTINGS_QUERY_KEY = ['push', 'settings'] as const;
const LOCALE: Record<Language, string> = { en: 'en-IN', hi: 'hi-IN', kn: 'kn-IN', te: 'te-IN', ta: 'ta-IN', ml: 'ml-IN' };

function when(iso: string, language: Language): string {
  return new Intl.DateTimeFormat(LOCALE[language], {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

export { useUnreadCount } from './unread';

/** The IST calendar day of an instant ("2026-12-07"), for "Today" and "Earlier". */
const istDay = (iso: string | number | Date) => new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 10);

export type InboxFilter = 'all' | 'jobs' | 'payments' | 'updates';
const FILTERS: { key: InboxFilter; label: MessageKey }[] = [
  { key: 'all', label: 'inbox.filter.all' },
  { key: 'jobs', label: 'inbox.filter.jobs' },
  { key: 'payments', label: 'inbox.filter.payments' },
  { key: 'updates', label: 'inbox.filter.account' },
];

/** Which filter a message belongs to (staff and vacancy news count as jobs, referral money as payments). */
export function filterOf(kind: string): Exclude<InboxFilter, 'all'> {
  const topic = topicOf(kind);
  if (topic === 'jobs' || topic === 'vacancy' || topic === 'staff') return 'jobs';
  if (topic === 'payments' || topic === 'referrals') return 'payments';
  return 'updates';
}

/** Repeats of the same message next to each other become one row with a count (newest kept). */
export function groupRepeats(items: InboxMessage[]): { message: InboxMessage; more: InboxMessage[] }[] {
  const out: { message: InboxMessage; more: InboxMessage[] }[] = [];
  for (const m of items) {
    const last = out[out.length - 1];
    if (last && last.message.kind === m.kind && last.message.title === m.title && last.message.profileId === m.profileId) last.more.push(m);
    else out.push({ message: m, more: [] });
  }
  return out;
}

export function InboxScreen({ api = defaultPushApi() }: { api?: PushApi }) {
  const { language, t: tr } = useI18n();
  const { account, setActiveProfileId } = useAuth();
  const queryClient = useQueryClient();
  const t = (key: Parameters<typeof pushText>[1], params?: Record<string, string | number>) => pushText(language, key, params);
  const params = useLocalSearchParams<{ filter?: string }>();
  const [filter, setFilter] = useState<InboxFilter>(FILTERS.some((f) => f.key === params.filter) ? (params.filter as InboxFilter) : 'all');
  const now = useNow();
  const today = istDay(now);
  const many = (account?.profiles.length ?? 0) > 1;
  const profileName = (id: string | null) => (id ? (account?.profiles.find((p) => p.id === id)?.displayName ?? null) : null);

  const inbox = useInfiniteQuery({
    queryKey: INBOX_QUERY_KEY,
    queryFn: ({ pageParam }) => api.inbox(pageParam, 20),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });

  const markRead = useMutation({ mutationFn: (id: string) => api.markRead(id), onSettled: refresh });
  const markAll = useMutation({ mutationFn: () => api.markAllRead(), onSettled: refresh });

  const open = (message: InboxMessage) => {
    if (!message.readAt) markRead.mutate(message.id);
    const role = account?.profiles.find((p) => p.id === message.profileId)?.kind ?? null;
    const target = targetFor({ ...message.data, deepLink: message.deepLink, kind: message.kind, profileId: message.profileId }, role);
    if (target.profileId && account?.profiles.some((p) => p.id === target.profileId)) setActiveProfileId(target.profileId);
    if (target.route !== '/inbox') router.push(target.route);
  };

  const pages = inbox.data?.pages ?? [];
  const all = pages.flatMap((p) => p.items);
  const items = filter === 'all' ? all : all.filter((m) => filterOf(m.kind) === filter);
  const rows = groupRepeats(items);
  const unread = pages[0]?.unreadCount ?? 0;

  return (
    <View style={styles.flex} testID="inbox-screen">
      <AppHeader title={t('inbox.title')} onBack={() => router.back()} />
      <Screen onRefresh={() => void refresh()} refreshing={inbox.isRefetching}>
        <View style={styles.filters} accessibilityRole="tablist" testID="inbox-filters">
          {FILTERS.map((f) => (
            <Pressable
              key={f.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: filter === f.key }}
              onPress={() => setFilter(f.key)}
              style={[styles.filter, filter === f.key && styles.filterOn]}
              testID={`inbox-filter-${f.key}`}
            >
              <Text style={filter === f.key ? styles.filterTextOn : styles.filterText}>{tr(f.label)}</Text>
            </Pressable>
          ))}
        </View>
        {inbox.isLoading ? (
          <LoadingState />
        ) : inbox.isError ? (
          <ErrorState error={inbox.error} onRetry={() => void inbox.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState emoji="📭" message={filter === 'all' ? t('inbox.empty') : tr('inbox.filterEmpty')} />
        ) : (
          <View style={styles.list}>
            <View style={styles.toolbar}>
              <Text variant="muted" testID="inbox-unread">
                {t('inbox.unread', { count: unread })}
              </Text>
              {unread > 0 ? (
                <Button label={t('inbox.markAll')} variant="secondary" onPress={() => markAll.mutate()} testID="inbox-mark-all" />
              ) : null}
            </View>
            <Card accent="orange">
              {rows.map(({ message, more }, index) => {
                const look = notificationStyle(message.kind);
                const about = many ? profileName(message.profileId) : null;
                const isToday = istDay(message.createdAt) === today;
                const showSection = index === 0 || isToday !== (istDay(rows[index - 1].message.createdAt) === today);
                return (
                  <View key={message.id}>
                  {showSection ? (
                    <Text variant="label" style={styles.section} testID={isToday ? 'inbox-section-today' : 'inbox-section-earlier'}>
                      {tr(isToday ? 'inbox.today' : 'inbox.earlier')}
                    </Text>
                  ) : null}
                  <Pressable
                    key={message.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: !message.readAt }}
                    onPress={() => open(message)}
                    testID={`inbox-item-${message.id}`}
                    style={({ pressed }) => [styles.row, index < rows.length - 1 && styles.divider, pressed && styles.pressed]}
                  >
                    <View style={[styles.bar, { backgroundColor: message.readAt ? 'transparent' : accents[look.accent].raw }]} testID={`inbox-bar-${message.id}`} />
                    <IconTile icon={look.icon} accent={look.accent} size={36} round testID={`inbox-icon-${message.id}`} />
                    <View style={styles.text}>
                      <Text variant={message.readAt ? 'body' : 'bodyStrong'}>{message.title}</Text>
                      <Text variant="muted">{message.body}</Text>
                      <Text variant="tiny" color={colors.faint}>
                        {[when(message.createdAt, language), about].filter(Boolean).join(' · ')}
                      </Text>
                      {more.length ? (
                        <Text variant="tiny" color={colors.soft} testID={`inbox-more-like-${message.id}`}>
                          {tr('inbox.moreLike', { count: more.length })}
                        </Text>
                      ) : null}
                    </View>
                    {message.priority === 'urgent' && !message.readAt ? (
                      <StatusChip label={t('inbox.urgent')} tone="tomato" dot testID={`inbox-urgent-${message.id}`} />
                    ) : !message.readAt ? (
                      <StatusChip label={t('inbox.new')} tone="blue" />
                    ) : null}
                  </Pressable>
                  </View>
                );
              })}
            </Card>
            {inbox.hasNextPage ? (
              <Button label={t('inbox.loadMore')} variant="secondary" onPress={() => void inbox.fetchNextPage()} loading={inbox.isFetchingNextPage} testID="inbox-more" />
            ) : null}
          </View>
        )}
        <Text variant="small" color={colors.faint} testID="inbox-footer">
          {tr('inbox.footer')}
        </Text>
        <Button label={t('settings.title')} variant="secondary" onPress={() => router.push(routes.settings)} testID="inbox-settings" />
      </Screen>
    </View>
  );
}

/** The three switches (proposal 5.4). Service is locked while a guarantee runs. */
export function NotificationSettingsCard({ api = defaultPushApi() }: { api?: PushApi }) {
  const { language } = useI18n();
  const queryClient = useQueryClient();
  const [saveError, setSaveError] = useState(false);
  const t = (key: Parameters<typeof pushText>[1], params?: Record<string, string | number>) => pushText(language, key, params);
  const settings = useQuery({ queryKey: SETTINGS_QUERY_KEY, queryFn: () => api.settings() });
  const save = useMutation({
    mutationFn: (change: Partial<Pick<NotificationSettings, 'service' | 'jobUpdates' | 'promotions'>>) => api.updateSettings(change),
    onMutate: () => setSaveError(false),
    onSuccess: (next) => queryClient.setQueryData(SETTINGS_QUERY_KEY, next),
    onError: () => setSaveError(true),
  });
  if (!settings.data) return null;
  const s = settings.data;
  const row = (key: 'service' | 'jobUpdates' | 'promotions', label: string, help: string, disabled = false) => (
    <View style={styles.switchRow} key={key}>
      <View style={styles.text}>
        <Text variant="bodyStrong">{label}</Text>
        <Text variant="muted">{help}</Text>
      </View>
      <Switch
        value={s[key]}
        disabled={disabled || save.isPending}
        onValueChange={(value) => save.mutate({ [key]: value })}
        accessibilityLabel={label}
        testID={`setting-${key}`}
      />
    </View>
  );
  return (
    <Card title={t('settings.title')} accent="cyan" testID="notification-settings">
      {row('service', t('settings.service'), s.serviceLocked ? t('settings.serviceLocked') : t('settings.serviceHelp'), s.serviceLocked)}
      {row('jobUpdates', t('settings.jobUpdates'), t('settings.jobUpdatesHelp'))}
      {row('promotions', t('settings.promotions'), t('settings.promotionsHelp'))}
      <Text variant="tiny" color={colors.faint} testID="settings-quiet">
        {s.quietStart && s.quietEnd ? t('settings.quietReal', { from: s.quietStart, to: s.quietEnd, cap: s.dailyCap }) : t('settings.quiet')}
      </Text>
      {saveError ? (
        <Text variant="small" color={colors.tomato} testID="settings-error">
          {t('settings.saveError')}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { gap: space.md },
  section: { marginTop: space.sm },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingVertical: space.md },
  bar: { width: 4, alignSelf: 'stretch', borderRadius: 2, marginLeft: -10 },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.border },
  pressed: { opacity: 0.7 },
  text: { flex: 1, gap: space.xxs },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.sm },
  filter: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, justifyContent: 'center' },
  filterOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  filterText: { color: colors.ink },
  filterTextOn: { color: colors.white },
});

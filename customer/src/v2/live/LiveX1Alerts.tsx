import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ProfileKind } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { defaultPushApi, type InboxMessage, type NotificationSettings, type PushApi } from '@/push/pushApi';
import { INBOX_QUERY_KEY } from '@/push/unread';
import { t2 } from '../i18n';
import { formatDayIst, formatTimeIst } from '../i18n/format';
import { useNav, type V2Route } from '../nav';
import { Between, Btn, C, Card, Col, Header, Icon, List, Pill, Screen, Tile, Toggle, Txt, ic, tileFg } from '../ui';
import { ErrorBody, LoadingBody } from './accountParts';
import { alertText } from './alertText';
import { HOME_SCREEN, LIVE_SCREENS } from './liveScreens';

/**
 * "Alerts", connected (the remade X1Alerts on Laboura's real server): the person's own inbox, as the
 * present app's Messages screen reads it (GET /me/inbox). Newest first, the server's own words and time,
 * read on open, "Mark all read", older pages on request, and which optional alerts are wanted (GET and PUT
 * /me/notification-settings). Alerts show inside the app only, so nothing here promises a message outside it. Nothing is made up: an empty inbox says so.
 */

/** The same key as the present app's notification switches, so both read one answer. */
const SETTINGS_QUERY_KEY = ['push', 'settings'] as const;

type SettingsChange = Partial<Pick<NotificationSettings, 'jobUpdates' | 'promotions'>>;

/** "Mon 9 Nov, 9:12 AM" in India time; empty when the server sent no usable time. */
export function alertTime(iso: string): string {
  return Number.isNaN(new Date(iso).getTime()) ? '' : `${formatDayIst(iso)}, ${formatTimeIst(iso)}`;
}

/** The remade screen a job seeker's message is about; null when it has none of its own. */
function jobSeekerScreen(kind: string): V2Route | null {
  const k = kind.toLowerCase();
  // A business tapped Interested, or both did.
  if (k.startsWith('interest_')) return 'J3Jobs';
  // An interview offer waits for a yes or no.
  if (k === 'interview_booked' || k.startsWith('offer_') || k === 'job_match') return 'J5Requests';
  if (k === 'interview_selected' || k === 'interview_not_selected') return 'J7MyJobs';
  if (k.startsWith('interview_')) return 'J6Interview';
  if (k.startsWith('joining_') || k.startsWith('hit_') || k.startsWith('guarantee_') || k === 'job_checkin' || k === 'selection_cancelled') return 'J7MyJobs';
  return null;
}

/** The remade screen a business's message is about; null when it has none of its own. */
function businessScreen(kind: string): V2Route | null {
  const k = kind.toLowerCase();
  if (k.startsWith('interest_')) return 'B3People';
  if (k.startsWith('interview') || k === 'candidates_shared' || k === 'vacancy_confirmed') return 'B5Hiring';
  if (k.startsWith('joining_') || k === 'claim_decided' || k === 'replacement_found' || k === 'replacement_cancelled') return 'B6Staff';
  return null;
}

/** A partner's people and rewards are all under Payouts. */
function partnerScreen(kind: string): V2Route | null {
  const k = kind.toLowerCase();
  return k.startsWith('referral_') || k.startsWith('payout_') ? 'R4Payouts' : null;
}

const OWN_SCREEN: Record<ProfileKind, (kind: string) => V2Route | null> = { job_seeker: jobSeekerScreen, business: businessScreen, referral_partner: partnerScreen };

/**
 * Where a tap on a message goes: its own remade screen only when that screen is connected, else the
 * home of that kind of profile. A message can never open an address of its own.
 */
export function alertScreen(kind: string, role: ProfileKind, live: ReadonlySet<V2Route> = LIVE_SCREENS): V2Route {
  const own = OWN_SCREEN[role](kind);
  return own && live.has(own) ? own : HOME_SCREEN[role];
}

export default function LiveX1Alerts({ pushApi = defaultPushApi() }: { pushApi?: PushApi }) {
  const nav = useNav();
  const queryClient = useQueryClient();
  const { account, activeProfile, setActiveProfileId } = useAuth();

  const inbox = useInfiniteQuery({
    queryKey: INBOX_QUERY_KEY,
    queryFn: ({ pageParam }) => pushApi.inbox(pageParam, 20),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
  const markRead = useMutation({ mutationFn: (id: string) => pushApi.markRead(id), onSettled: refresh });
  const markAll = useMutation({ mutationFn: () => pushApi.markAllRead(), onSettled: refresh });

  const profiles = account?.profiles ?? [];
  const many = profiles.length > 1;
  const pages = inbox.data?.pages ?? [];
  const items = pages.flatMap((page) => page.items);
  const unread = pages[0]?.unreadCount ?? 0;

  const open = (message: InboxMessage) => {
    if (!message.readAt) markRead.mutate(message.id);
    // The profile the message is about becomes the open one, as in the present app.
    const about = profiles.find((p) => p.id === message.profileId) ?? null;
    if (about && about.id !== activeProfile?.id) setActiveProfileId(about.id);
    const role = about?.kind ?? activeProfile?.kind ?? null;
    if (role) nav.go(alertScreen(message.kind, role));
  };

  return (
    <Screen
      testID="x1-alerts-live"
      header={
        <Header
          back
          title="Alerts"
          right={
            unread > 0 ? (
              <Txt v="small" w={600} color={C.white} onPress={() => markAll.mutate()} style={styles.readAll} testID="x1-read-all">
                Mark all read
              </Txt>
            ) : null
          }
        />
      }
    >
      {inbox.isLoading ? <LoadingBody /> : null}
      {inbox.isError ? <ErrorBody error={inbox.error} onRetry={() => void inbox.refetch()} /> : null}

      {inbox.data && items.length === 0 ? (
        <Card variant="soft" gap={6}>
          <Txt v="h2" testID="x1-empty">No alerts yet</Txt>
          <Txt v="small" muted>News about your sign-up and your interviews will come here.</Txt>
        </Card>
      ) : null}

      {items.length > 0 ? (
        <>
          <Txt v="tiny" muted w={600} testID="x1-unread">{unread > 0 ? t2('{n} not read', { n: unread }) : 'All read'}</Txt>
          <List>
            {items.map((message, i) => {
              const isUnread = !message.readAt;
              const urgent = message.priority === 'urgent' && isUnread;
              const about = many ? (profiles.find((p) => p.id === message.profileId)?.displayName ?? null) : null;
              const time = alertTime(message.createdAt);
              const tone = urgent ? 'orange' : 'blue';
              return (
                <Pressable
                  key={message.id}
                  onPress={() => open(message)}
                  accessibilityRole="button"
                  accessibilityLabel={[alertText(message.title), alertText(message.body), time, isUnread ? t2('Not read') : null].filter(Boolean).join('. ')}
                  style={[styles.row, { backgroundColor: isUnread ? C.soft : C.white }, i === items.length - 1 ? { borderBottomWidth: 0 } : null]}
                  testID={`x1-item-${message.id}`}
                >
                  <Tile small tone={tone}>
                    <Icon d={ic.bell} size={19} color={tileFg(tone)} sw={2.2} />
                  </Tile>
                  <Col grow gap={4}>
                    <Between align="flex-start">
                      <Txt v="small" w={700} style={{ flex: 1 }}>{alertText(message.title)}</Txt>
                      {urgent ? <Pill tone="red">Urgent</Pill> : null}
                    </Between>
                    <Txt v="tiny" muted>{alertText(message.body)}</Txt>
                    <Txt v="tiny" muted>{[time, about].filter(Boolean).join(' · ')}</Txt>
                  </Col>
                  {isUnread ? <View style={styles.dot} testID={`x1-unread-dot-${message.id}`} /> : null}
                </Pressable>
              );
            })}
          </List>
          {inbox.hasNextPage ? (
            <Btn
              label={inbox.isFetchingNextPage ? 'Loading…' : 'Show older alerts'}
              variant="line"
              disabled={inbox.isFetchingNextPage}
              onPress={() => void inbox.fetchNextPage()}
              testID="x1-more"
            />
          ) : null}
        </>
      ) : null}

      <AlertSwitches pushApi={pushApi} jobs={profiles.some((p) => p.kind === 'job_seeker')} />
    </Screen>
  );
}

/**
 * Which optional alerts come to this page. The server always keeps interviews, offers, payments and the person's
 * status in this inbox, whatever its own "service" switch says (that one is only about messages outside the app), so
 * they have no switch here. Nothing is drawn until the server has answered.
 */
function AlertSwitches({ pushApi, jobs }: { pushApi: PushApi; jobs: boolean }) {
  const queryClient = useQueryClient();
  const [saveError, setSaveError] = useState(false);
  const settings = useQuery({ queryKey: SETTINGS_QUERY_KEY, queryFn: () => pushApi.settings() });
  const save = useMutation({
    mutationFn: (change: SettingsChange) => pushApi.updateSettings(change),
    onMutate: () => setSaveError(false),
    onSuccess: (next) => queryClient.setQueryData(SETTINGS_QUERY_KEY, next),
    onError: () => setSaveError(true),
  });
  if (!settings.data) return null;
  const s = settings.data;
  const change = (key: 'jobUpdates' | 'promotions', value: boolean) => {
    if (!save.isPending) save.mutate({ [key]: value });
  };
  return (
    <Card gap={12} testID="x1-settings">
      <Txt v="h2">Which alerts you get</Txt>
      <Txt v="tiny" muted>Alerts show here, inside the app.</Txt>
      <Between gap={12}>
        <Col grow gap={2}>
          <Txt v="small" w={700}>Interviews, payments and your status</Txt>
          <Txt v="tiny" muted>Always shown.</Txt>
        </Col>
        <Pill tone="grey">Always on</Pill>
      </Between>
      {jobs ? (
        <Between gap={12}>
          <Col grow gap={2}>
            <Txt v="small" w={700}>Job updates</Txt>
            <Txt v="tiny" muted>News about jobs for you, and how your job is going.</Txt>
          </Col>
          <Toggle on={s.jobUpdates} onChange={(value) => change('jobUpdates', value)} label="Job updates" />
        </Between>
      ) : null}
      <Between gap={12}>
        <Col grow gap={2}>
          <Txt v="small" w={700}>Offers and promotions</Txt>
          <Txt v="tiny" muted>Only if you want them. You can turn this off any time.</Txt>
        </Col>
        <Toggle on={s.promotions} onChange={(value) => change('promotions', value)} label="Offers and promotions" />
      </Between>
      {saveError ? <Txt v="tiny" w={600} color={C.redText} testID="x1-settings-error">Could not save. Please try again.</Txt> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  readAll: { paddingVertical: 11, paddingHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 13, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: C.lineSoft, minHeight: 58 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.badge, marginTop: 6 },
});

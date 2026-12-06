import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { errorText } from '@/api/errorText';
import { queryKeys } from '@/api/queryClient';
import type { Journey, JourneyEntry, JourneyHit } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { Banner, Button, Card, EmptyState, ErrorState, IconTile, LoadingState, StatGrid, StatTile, StatusChip, TabScreen, Text } from '@/components';
import { RadioGroup } from '@/components/form';
import { useI18n, type MessageKey } from '@/i18n';
import { countdown } from '@/lib/countdown';
import { formatDayIst, formatTimeIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { offlineAgo } from '@/lib/offlineCache';
import { ReadAloudButton } from '@/lib/readAloud';
import { useOfflineCopy } from '@/lib/useOfflineQuery';
import { useNow } from '@/lib/useNow';
import { routes } from '@/navigation/routes';
import { colors } from '@/theme';
import { AskTimeChange } from '../Home/AskTimeChange';
import { journeyLook, journeyTitle } from './journeyText';

const DECLINE_REASONS = ['salary', 'distance', 'timing', 'found_job', 'other'] as const;
type DeclineReason = (typeof DECLINE_REASONS)[number];

const HIT_REASON: Record<JourneyHit['reason'], MessageKey> = {
  no_pickup: 'jobs.hit.no_pickup',
  offer_declined: 'jobs.hit.offer_declined',
  offer_no_reply: 'jobs.hit.offer_no_reply',
  interview_no_show: 'jobs.hit.interview_no_show',
};

/** Google Maps directions to a booked interview. */
export function journeyDirections(e: JourneyEntry): string | null {
  if (e.latitude !== null && e.longitude !== null) return `https://www.google.com/maps/dir/?api=1&destination=${e.latitude},${e.longitude}`;
  if (e.address) return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(e.address)}`;
  return null;
}

function salaryLine(e: JourneyEntry, t: (key: MessageKey, params?: Record<string, string | number>) => string): string | null {
  if (!e.salaryMinPaise && !e.salaryMaxPaise) return null;
  const per = e.salaryPeriod === 'daily' ? t('form.perDayShort') : t('form.perMonthShort');
  const range = e.salaryMinPaise && e.salaryMaxPaise && e.salaryMaxPaise !== e.salaryMinPaise ? `${rupees(e.salaryMinPaise)} – ${rupees(e.salaryMaxPaise)}` : rupees((e.salaryMinPaise || e.salaryMaxPaise) as number);
  return `${range}${per}`;
}

/** Yes / No to an open offer. No shows the hit warning first, then why, then sends with confirmHit. */
function OfferReplyBox({ profileId, entry, hits, hitsMax }: { profileId: string; entry: JourneyEntry; hits: number; hitsMax: number }) {
  const { t } = useI18n();
  const api = useCustomerApi();
  const client = useQueryClient();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState<DeclineReason | null>(null);
  const reply = useMutation({
    mutationFn: (answer: 'yes' | 'no') =>
      api.replyToOffer(profileId, entry.interviewId as string, answer === 'yes' ? { answer } : { answer, reason: reason ? t(`jobs.decline.${reason}`) : null, confirmHit: true }),
    onSuccess: (journey: Journey) => {
      client.setQueryData(queryKeys.journey(profileId), journey);
      void client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
      setDeclining(false);
    },
    onError: (err) => {
      // The server asks to confirm the hit (e.g. it counted differently): show the warning.
      if (isApiError(err) && err.code === 'CONFIRM_HIT') setDeclining(true);
    },
  });
  if (!entry.interviewId) return null;
  const error = reply.error && !(isApiError(reply.error) && reply.error.code === 'CONFIRM_HIT') ? errorText(t, reply.error) : null;
  return (
    <View style={styles.gap}>
      {error ? <Banner tone="error" message={error} testID="jobs-reply-error" /> : null}
      {!declining ? (
        <View style={styles.row}>
          <View style={styles.flex}>
            <Button label={t('jobs.yes')} onPress={() => reply.mutate('yes')} loading={reply.isPending && reply.variables === 'yes'} testID={`jobs-yes-${entry.id}`} />
          </View>
          <View style={styles.flex}>
            <Button label={t('jobs.no')} variant="secondary" onPress={() => setDeclining(true)} disabled={reply.isPending} testID={`jobs-no-${entry.id}`} />
          </View>
        </View>
      ) : (
        <View style={styles.gap} testID={`jobs-decline-${entry.id}`}>
          <Banner tone="warn" title={t('jobs.noWarnTitle')} message={t('jobs.noWarn', { now: hits + 1, max: hitsMax })} testID="jobs-hit-warning" />
          <RadioGroup
            label={t('jobs.whyNo')}
            value={reason}
            options={DECLINE_REASONS.map((r) => ({ value: r, label: t(`jobs.decline.${r}`) }))}
            onChange={setReason}
            testID="jobs-decline-reason"
          />
          <Button label={t('jobs.noConfirm')} variant="danger" onPress={() => reply.mutate('no')} disabled={!reason} loading={reply.isPending} testID="jobs-no-confirm" />
          <Button label={t('jobs.noBack')} variant="secondary" onPress={() => setDeclining(false)} testID="jobs-no-back" />
        </View>
      )}
    </View>
  );
}

function EntryCard({ profileId, e, journey, now }: { profileId: string; e: JourneyEntry; journey: Journey; now: number }) {
  const { t } = useI18n();
  const look = journeyLook(e);
  const title = journeyTitle(e, t);
  const salary = salaryLine(e, t);
  const when = e.startsAt ? t('jsHome.interviewAt', { day: formatDayIst(e.startsAt), time: formatTimeIst(e.startsAt) }) : null;
  const replyLeft = countdown(e.replyDueAt, now);
  const startsLeft = countdown(e.startsAt, now);
  const directions = e.kind === 'interview_booked' ? journeyDirections(e) : null;
  const spoken = [title, when, salary, e.kind === 'offer' && e.replyDueAt ? t('jsHome.replyBy', { day: formatDayIst(e.replyDueAt), time: formatTimeIst(e.replyDueAt) }) : null].filter(Boolean).join('. ');
  return (
    <Card testID={`jobs-entry-${e.kind}-${e.id}`}>
      <View style={styles.entryHead}>
        <IconTile icon={look.icon} accent={look.accent} size={38} round />
        <View style={styles.flex}>
          <Text variant="bodyStrong">{title}</Text>
          <Text variant="muted">{formatDayIst(e.at)}</Text>
        </View>
        {e.hit ? <StatusChip label={t('jobs.hitChip')} tone="tomato" testID={`jobs-hit-chip-${e.id}`} /> : null}
      </View>
      <View style={styles.gap}>
        {when && e.kind !== 'interview_rescheduled' ? <Text variant="bodyStrong">{startsLeft && (e.kind === 'offer' || e.kind === 'interview_booked') ? `${when} · ${t(startsLeft.key, startsLeft.params)}` : when}</Text> : null}
        {e.kind === 'interview_rescheduled' && e.newStartsAt ? <Text variant="bodyStrong">{t('jobs.newTime', { day: formatDayIst(e.newStartsAt), time: formatTimeIst(e.newStartsAt) })}</Text> : null}
        {salary && (e.kind === 'offer' || e.kind === 'shared') ? <Text>{salary}</Text> : null}
        {e.address && e.kind === 'interview_booked' ? <Text>{e.address}</Text> : null}
        {e.kind === 'offer' && e.replyDueAt ? (
          <Text variant="bodyStrong" color={colors.crit} testID={`jobs-reply-by-${e.id}`}>
            {`${t('jsHome.replyBy', { day: formatDayIst(e.replyDueAt), time: formatTimeIst(e.replyDueAt) })}${replyLeft ? ` · ${t(replyLeft.key, replyLeft.params)}` : ''}`}
          </Text>
        ) : null}
        {e.kind === 'offer' ? <Text variant="muted">{t('jobs.offerNote')}</Text> : null}
        {e.kind === 'interview_done' && e.result === 'selected' ? (
          <Text testID={`jobs-selected-${e.id}`}>
            {[e.selectedSalaryPaise ? t('jobs.salary', { amount: rupees(e.selectedSalaryPaise) }) : null, e.joiningDate ? t('jobs.joining', { day: formatDayIst(e.joiningDate) }) : null].filter(Boolean).join(' · ')}
          </Text>
        ) : null}
        {e.kind === 'interview_done' && e.result === 'not_selected' && e.resultReason ? <Text variant="muted">{t('jobs.reason', { reason: e.resultReason })}</Text> : null}
        {e.kind === 'interview_cancelled' && e.cancelReason ? <Text variant="muted">{t('jobs.reason', { reason: e.cancelReason })}</Text> : null}
        {e.hit ? <Text variant="muted">{t('jobs.hitCounted')}</Text> : null}
        {e.kind === 'offer' || e.kind === 'interview_booked' ? <ReadAloudButton text={spoken} testID={`jobs-listen-${e.id}`} /> : null}
        {e.kind === 'offer' && e.canReply ? <OfferReplyBox profileId={profileId} entry={e} hits={journey.counts.hits} hitsMax={journey.counts.hitsMax} /> : null}
        {directions ? <Button label={t('jsHome.directions')} variant="secondary" onPress={() => void Linking.openURL(directions)} testID={`jobs-directions-${e.id}`} /> : null}
        {e.kind === 'interview_booked' ? (
          <AskTimeChange profileId={profileId} interviewId={e.interviewId ?? undefined} canAsk={e.canAskTimeChange} requested={e.timeChangeRequested} testID={`jobs-ask-time-${e.id}`} />
        ) : null}
      </View>
    </Card>
  );
}

/**
 * App v3 (6 Dec 2026): My jobs — everything that happened since he paid,
 * newest first: profile shared (trade and area only), offers with Yes / No,
 * interviews booked (business, address, directions), went or missed, the
 * result, joined; then his hits with dates and "Think this is wrong? Ask us".
 * The counts on top show the promise being kept (day X of 30). No business
 * name before an interview is booked (no-bypass).
 */
export default function Jobs() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.kind === 'job_seeker' ? activeProfile.id : '';
  const params = useLocalSearchParams<{ entry?: string }>();
  const query = useQuery({ queryKey: queryKeys.journey(profileId), queryFn: () => api.journey(profileId), enabled: !!profileId });
  const { data, offlineSince } = useOfflineCopy<Journey>(profileId ? `journey-${profileId}` : null, query);
  const now = useNow();
  const g = data?.guarantee ?? null;
  const entries = data ? [...data.entries] : [];
  // A message opened the app on one step: put it first.
  if (params.entry) entries.sort((a, b) => Number(b.interviewId === params.entry || b.id === params.entry) - Number(a.interviewId === params.entry || a.id === params.entry));
  return (
    <TabScreen tab="jobs" title={t('tabs.jobs')} onRefresh={() => void query.refetch()} refreshing={query.isRefetching} testID="jobs">
      {!profileId ? <EmptyState emoji="🧑‍🍳" message={t('jobs.notJobSeeker')} /> : null}
      {offlineSince !== null ? <Banner tone="warn" message={t('offline.updated', { when: offlineAgo(offlineSince, now, t) })} testID="jobs-offline" /> : null}
      {query.isLoading && !data ? <LoadingState /> : null}
      {query.isError && !data ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {data ? (
        <>
          <Card title={g ? t('jobs.dayOf', { day: g.day, of: g.of }) : t('jobs.summary')} accent="royal" testID="jobs-counts">
            {g ? <Text variant="muted">{t('jsHome.endsOn', { date: formatDayIst(g.endsAt) })}</Text> : null}
            <StatGrid>
              <StatTile label={t('jobs.count.shared')} value={data.counts.shared} accent="cyan" icon="share" testID="jobs-count-shared" />
              <StatTile label={t('jobs.count.offers')} value={data.counts.offers} accent="gold" icon="briefcase" testID="jobs-count-offers" />
              <StatTile label={t('jobs.count.interviews')} value={data.counts.interviews} accent="royal" icon="calendar" testID="jobs-count-interviews" />
              <StatTile label={t('jobs.count.hits')} value={`${data.counts.hits}/${data.counts.hitsMax}`} accent="orange" icon="clock" testID="jobs-count-hits" />
            </StatGrid>
          </Card>
          {entries.length === 0 ? (
            <Card testID="jobs-empty">
              <EmptyState compact emoji="🔍" message={g ? t('jobs.emptyRunning') : t('jobs.emptyNotStarted')} />
              {!g ? <Button label={t('jsHome.continue')} onPress={() => router.replace(routes.home)} testID="jobs-empty-home" /> : null}
            </Card>
          ) : (
            entries.map((e) => <EntryCard key={e.id} profileId={profileId} e={e} journey={data} now={now} />)
          )}
          <Card title={t('jobs.hitsTitle')} accent="orange" testID="jobs-hits">
            {data.hits.length === 0 ? (
              <Text variant="muted" testID="jobs-hits-none">
                {t('jobs.hitsNone')}
              </Text>
            ) : (
              <View style={styles.gap}>
                {data.hits.map((h) => (
                  <View key={h.id} style={styles.hitRow} testID={`jobs-hit-${h.id}`}>
                    <View style={styles.flex}>
                      <Text variant={h.reversed ? 'muted' : 'bodyStrong'}>{t(HIT_REASON[h.reason])}</Text>
                      <Text variant="muted">{formatDayIst(h.at)}</Text>
                    </View>
                    {h.reversed ? <StatusChip label={t('jobs.hitReversed')} tone="green" /> : null}
                  </View>
                ))}
                <Button label={t('jobs.hitWrong')} variant="secondary" onPress={() => router.push(routes.helpTopic('interview'))} testID="jobs-hit-wrong" />
              </View>
            )}
            <Text variant="muted">{t('jsHome.hitsExplain', { max: data.counts.hitsMax })}</Text>
          </Card>
        </>
      ) : null}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  entryHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  hitRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});

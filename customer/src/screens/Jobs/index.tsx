import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { queryKeys } from '@/api/queryClient';
import type { Journey, JourneyEntry, ProfileHome } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { Banner, Button, Card, EmptyState, ErrorState, Icon, LoadingState, StatusChip, TabScreen, Text } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { countdown } from '@/lib/countdown';
import { formatDayIst, formatTimeIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { offlineAgo } from '@/lib/offlineCache';
import { useOfflineCopy } from '@/lib/useOfflineQuery';
import { useNow } from '@/lib/useNow';
import { routes } from '@/navigation/routes';
import { colors, fonts, radius, shadow } from '@/theme';
import { AskTimeChange } from '../Home/AskTimeChange';
import { HIT_LONG, HitsSheet } from './HitsSheet';
import { hitBody, interviewWhen, OfferSheet, salaryRange, useOfferReply } from './OfferSheet';
import { journeyTitle } from './journeyText';

type Filter = 'all' | 'offers' | 'interviews' | 'results';

/** Google Maps directions to a booked interview. */
export function journeyDirections(e: JourneyEntry): string | null {
  if (e.latitude !== null && e.longitude !== null) return `https://www.google.com/maps/dir/?api=1&destination=${e.latitude},${e.longitude}`;
  if (e.address) return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(e.address)}`;
  return null;
}

const isOpenOffer = (e: JourneyEntry) => e.kind === 'offer' && e.canReply;
const isUpcoming = (e: JourneyEntry, now: number) => e.kind === 'interview_booked' && !!e.startsAt && new Date(e.startsAt).getTime() > now - 3 * 3_600_000;
const sameIstDay = (a: string, now: number) => formatDayIst(a) === formatDayIst(now);

/** Offer → Interview → Result, the step he is on filled. */
function Progress({ at }: { at: 0 | 1 | 2 }) {
  const { t } = useI18n();
  const labels: MessageKey[] = ['jobs2.stepOffer', 'jobs2.stepInterview', 'jobs2.stepResult'];
  return (
    <View style={styles.progress} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {labels.map((l, i) => (
        <View key={l} style={styles.progressStep}>
          <View style={[styles.progressBar, i <= at && styles.progressOn]} />
          <Text variant="tiny" color={i <= at ? colors.blue : colors.faint}>
            {t(l)}
          </Text>
        </View>
      ))}
    </View>
  );
}

function OfferCard({ profileId, e, refundPaise, now, onOpen }: { profileId: string; e: JourneyEntry; refundPaise: number | null; now: number; onOpen: () => void }) {
  const { t } = useI18n();
  const { reply, confirm, setConfirm, error } = useOfferReply(profileId, e);
  const left = countdown(e.replyDueAt, now);
  const salary = salaryRange(e, t);
  const when = interviewWhen(e, t);
  return (
    <View style={[styles.card, styles.offerCard]} testID={`jobs-entry-offer-${e.id}`}>
      <View style={styles.cardHead}>
        <Text style={styles.eyebrowGold}>{t('jobs2.newOffer')}</Text>
        {left ? (
          <Text style={styles.dueText} testID={`jobs-reply-by-${e.id}`}>
            {t('offer.replyIn', { left: t(left.key, left.params) })}
          </Text>
        ) : null}
      </View>
      <Text variant="h2" accessibilityLabel={journeyTitle(e, t)}>
        {e.trade ?? t('jobs.aJob')}
      </Text>
      {salary ? <Text variant="bodyStrong">{salary}</Text> : null}
      {e.area ? <Text variant="muted">{e.area}</Text> : null}
      {when ? <Text>{t('jobs2.interviewOn', { when })}</Text> : null}
      <Progress at={0} />
      {confirm ? (
        <View style={styles.gap} testID="jobs-hit-warning">
          <Banner tone="warn" title={t('offer.hitTitle')} message={hitBody(t, confirm, refundPaise)} />
          <View style={styles.row}>
            <Button label={t('offer.goBack')} variant="secondary" onPress={() => setConfirm(null)} style={styles.flex} testID="jobs-no-back" />
            <Button label={t('offer.noAnyway')} variant="danger" loading={reply.isPending} onPress={() => reply.mutate({ answer: 'no', confirmHit: true })} style={styles.flex} testID="jobs-no-confirm" />
          </View>
        </View>
      ) : e.interviewId ? (
        <View style={styles.row}>
          <Button label={t('offer.yes')} loading={reply.isPending && reply.variables?.answer === 'yes'} disabled={reply.isPending} onPress={() => reply.mutate({ answer: 'yes' })} style={styles.grow} testID={`jobs-yes-${e.id}`} />
          <Button label={t('offer.no')} variant="secondary" loading={reply.isPending && reply.variables?.answer === 'no'} disabled={reply.isPending} onPress={() => reply.mutate({ answer: 'no' })} style={styles.flex} testID={`jobs-no-${e.id}`} />
        </View>
      ) : null}
      {error ? <Banner tone="error" message={errorText(t, error)} testID="jobs-reply-error" /> : null}
      <View style={styles.footRow}>
        <Text variant="muted" style={styles.flex}>
          {t('offer.afterYes')}
        </Text>
        <Pressable accessibilityRole="button" onPress={onOpen} style={styles.link} testID={`jobs-open-offer-${e.id}`}>
          <Text style={styles.linkText}>{t('offer.open')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function InterviewCard({ profileId, e, now }: { profileId: string; e: JourneyEntry; now: number }) {
  const { t } = useI18n();
  const today = e.startsAt ? sameIstDay(e.startsAt, now) : false;
  const phone = e.interviewType === 'phone';
  const directions = phone ? null : journeyDirections(e);
  return (
    <View style={[styles.card, styles.interviewCard]} testID={`jobs-entry-interview_booked-${e.id}`}>
      <View style={styles.cardHead}>
        <Text style={styles.eyebrowBlue}>{today ? t('jobs2.interviewToday') : t('jobs2.interviewLabel')}</Text>
        {e.startsAt ? <Text style={styles.timeBig}>{today ? formatTimeIst(e.startsAt) : `${formatDayIst(e.startsAt)} · ${formatTimeIst(e.startsAt)}`}</Text> : null}
      </View>
      <Text variant="h2">{e.businessName ?? e.trade ?? ''}</Text>
      <Text variant="muted">{[phone ? t('jobs2.phoneInterview') : null, e.trade, e.address].filter(Boolean).join(' · ')}</Text>
      {phone && e.startsAt ? <Text>{t('jobs2.phoneNote', { time: formatTimeIst(e.startsAt) })}</Text> : null}
      <Progress at={1} />
      {directions ? (
        <Button label={t('jsHome.directions')} icon={<Icon name="navigate" size={18} color={colors.white} />} onPress={() => void Linking.openURL(directions)} testID={`jobs-directions-${e.id}`} />
      ) : null}
      <AskTimeChange profileId={profileId} interviewId={e.interviewId ?? undefined} canAsk={e.canAskTimeChange} requested={e.timeChangeRequested} label={t('jobs2.changeTime')} testID={`jobs-ask-time-${e.id}`} />
    </View>
  );
}

function EarlierRow({ e, running, last }: { e: JourneyEntry; running: boolean; last: boolean }) {
  const { t } = useI18n();
  const extra: string[] = [];
  if (e.kind === 'interview_done' && e.result === 'selected') {
    if (e.selectedSalaryPaise) extra.push(t('jobs.salary', { amount: rupees(e.selectedSalaryPaise) }));
    // 21 Dec 2026: the business recorded less than the job offered; our team checks it with the business.
    if (e.offeredSalaryPaise) extra.push(t('jobs.offeredMore', { amount: rupees(e.offeredSalaryPaise) }));
    if (e.joiningDate) extra.push(t('jobs.joining', { day: formatDayIst(e.joiningDate) }));
  }
  if (e.kind === 'interview_done' && e.result === 'not_selected') {
    if (e.resultReason) extra.push(e.resultReason);
    extra.push(running ? t('jobs2.notSelected') : t('jobs2.notAHit'));
  }
  if (e.kind === 'interview_cancelled' && e.cancelReason) extra.push(t('jobs.reason', { reason: e.cancelReason }));
  if (e.kind === 'interview_rescheduled' && e.newStartsAt) extra.push(t('jobs.newTime', { day: formatDayIst(e.newStartsAt), time: formatTimeIst(e.newStartsAt) }));
  if (e.kind === 'offer' && !e.canReply && e.startsAt) extra.push(t('jobs2.interviewOn', { when: interviewWhen(e, t) ?? '' }));
  if (e.hit) extra.push(t('jobs.hitCounted'));
  const dot = e.hit ? colors.orangeRaw : e.kind === 'joined' || e.result === 'selected' ? colors.green : e.kind === 'interview_booked' ? colors.blue : '#8A97B3';
  return (
    <View style={[styles.earlier, !last && styles.earlierLine]} testID={`jobs-entry-${e.kind}-${e.id}`}>
      <View style={[styles.dot, { backgroundColor: dot }]} />
      <View style={styles.flex}>
        <Text variant="bodyStrong">{journeyTitle(e, t)}</Text>
        <Text variant="muted">{[formatDayIst(e.at), ...extra].join(' · ')}</Text>
      </View>
      {e.hit ? <StatusChip label={t('jobs.hitChip')} tone="tomato" testID={`jobs-hit-chip-${e.id}`} /> : null}
    </View>
  );
}

/**
 * My jobs (7 Dec 2026 redesign, prototype JsJobs): the 30 days and the counts on top with the hits
 * (a tap opens "Your hits"), filters, then what needs him now — open offers (Yes / No, the offer
 * sheet) and upcoming interviews (Directions, Change time) — and everything earlier as a list.
 * Business name and address only from a booked interview on (no-bypass; the server sends none
 * before). The 30-day dates and every count are the server's (journey).
 */
export default function Jobs() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.kind === 'job_seeker' ? activeProfile.id : '';
  const params = useLocalSearchParams<{ entry?: string }>();
  const query = useQuery({ queryKey: queryKeys.journey(profileId), queryFn: () => api.journey(profileId), enabled: !!profileId });
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId });
  const { data, offlineSince } = useOfflineCopy<Journey>(profileId ? `journey-${profileId}` : null, query);
  const now = useNow();
  const [filter, setFilter] = useState<Filter>('all');
  const [hitsOpen, setHitsOpen] = useState(false);
  const [offer, setOffer] = useState<JourneyEntry | null>(null);
  const homeData = home.data as ProfileHome | undefined;
  const refundPaise = homeData?.kind === 'job_seeker' ? homeData.payment.amountPaise : null;
  const g = data?.guarantee ?? null;
  const entries = data ? [...data.entries] : [];
  // A message opened the app on one step: put it first.
  if (params.entry) entries.sort((a, b) => Number(b.interviewId === params.entry || b.id === params.entry) - Number(a.interviewId === params.entry || a.id === params.entry));
  const offers = entries.filter(isOpenOffer);
  const interviews = entries.filter((e) => isUpcoming(e, now));
  const active = new Set([...offers, ...interviews].map((e) => e.id));
  const earlier = entries.filter((e) => !active.has(e.id));
  const results = earlier.filter((e) => ['interview_done', 'interview_missed', 'joined', 'offer_declined', 'offer_no_reply', 'interview_cancelled'].includes(e.kind));
  const show = {
    offers: filter === 'all' || filter === 'offers',
    interviews: filter === 'all' || filter === 'interviews',
    earlier: filter === 'all' ? earlier : filter === 'results' ? results : [],
  };
  const filters: { key: Filter; label: string }[] = [
    { key: 'all', label: t('jobs2.filter.all') },
    { key: 'offers', label: t('jobs2.filter.offers', { count: offers.length }) },
    { key: 'interviews', label: t('jobs2.filter.interviews', { count: interviews.length }) },
    { key: 'results', label: t('jobs2.filter.results') },
  ];
  const nothingShown = (show.offers ? offers.length : 0) + (show.interviews ? interviews.length : 0) + show.earlier.length === 0;

  return (
    <TabScreen tab="jobs" title={t('tabs.jobs')} onRefresh={() => void query.refetch()} refreshing={query.isRefetching} testID="jobs">
      {!profileId ? <EmptyState emoji="🧑‍🍳" message={t('jobs.notJobSeeker')} /> : null}
      {offlineSince !== null ? <Banner tone="warn" message={t('offline.updated', { when: offlineAgo(offlineSince, now, t) })} testID="jobs-offline" /> : null}
      {query.isLoading && !data ? <LoadingState /> : null}
      {query.isError && !data ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {data ? (
        <>
          <View style={styles.summary} testID="jobs-counts">
            <Text style={styles.summaryTitle}>{g ? t('jobs.dayOf', { day: g.day, of: g.of }) : t('jobs.summary')}</Text>
            {g ? <Text style={styles.summarySub}>{t('jobs2.offerBy', { date: formatDayIst(g.endsAt) })}</Text> : null}
            <View style={styles.stats}>
              {(
                [
                  ['shared', data.counts.shared, 'jobs.count.shared'],
                  ['offers', data.counts.offers, 'jobs.count.offers'],
                  ['interviews', data.counts.interviews, 'jobs.count.interviews'],
                ] as const
              ).map(([key, value, label]) => (
                <View key={key} style={styles.stat} testID={`jobs-count-${key}`}>
                  <Text style={styles.statValue}>{value}</Text>
                  <Text style={styles.statLabel}>{t(label)}</Text>
                </View>
              ))}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${t('jobs.count.hits')} ${data.counts.hits}/${data.counts.hitsMax}`}
                onPress={() => setHitsOpen(true)}
                style={[styles.stat, styles.hitStat, data.counts.hits > 0 && styles.hitStatOn]}
                testID="jobs-count-hits"
              >
                <Text style={[styles.statValue, data.counts.hits > 0 && styles.hitValue]}>{`${data.counts.hits}/${data.counts.hitsMax}`}</Text>
                <Text style={styles.statLabel}>{`${t('jobs.count.hits')} ›`}</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.filters} accessibilityRole="tablist" testID="jobs-filters">
            {filters.map((f) => (
              <Pressable key={f.key} accessibilityRole="tab" accessibilityState={{ selected: filter === f.key }} onPress={() => setFilter(f.key)} style={[styles.filter, filter === f.key && styles.filterOn]} testID={`jobs-filter-${f.key}`}>
                <Text style={filter === f.key ? styles.filterTextOn : styles.filterText}>{f.label}</Text>
              </Pressable>
            ))}
          </View>

          {entries.length === 0 ? (
            <Card testID="jobs-empty">
              <EmptyState compact emoji="🔍" message={g ? t('jobs.emptyRunning') : t('jobs.emptyNotStarted')} />
              {!g ? <Button label={t('jsHome.continue')} onPress={() => router.replace(routes.home)} testID="jobs-empty-home" /> : null}
            </Card>
          ) : nothingShown ? (
            <Text variant="muted" testID="jobs-filter-empty">
              {t('jobs2.filterEmpty')}
            </Text>
          ) : null}

          {show.offers ? offers.map((e) => <OfferCard key={e.id} profileId={profileId} e={e} refundPaise={refundPaise} now={now} onOpen={() => setOffer(e)} />) : null}
          {show.interviews ? interviews.map((e) => <InterviewCard key={e.id} profileId={profileId} e={e} now={now} />) : null}

          {show.earlier.length ? (
            <View style={styles.gap}>
              <Text variant="label">{t('jobs2.earlier')}</Text>
              <View style={styles.card}>
                {show.earlier.map((e, i) => (
                  <EarlierRow key={e.id} e={e} running={!!g} last={i === show.earlier.length - 1} />
                ))}
              </View>
            </View>
          ) : null}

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
                      <Text variant={h.reversed ? 'muted' : 'bodyStrong'}>{t(HIT_LONG[h.reason])}</Text>
                      <Text variant="muted">{formatDayIst(h.at)}</Text>
                    </View>
                    {h.reversed ? <StatusChip label={t('jobs.hitReversed')} tone="green" /> : null}
                  </View>
                ))}
                <Button label={t('jobs.hitWrong')} variant="secondary" onPress={() => setHitsOpen(true)} testID="jobs-hit-wrong" />
              </View>
            )}
          </Card>

          <HitsSheet
            visible={hitsOpen}
            onClose={() => setHitsOpen(false)}
            hits={data.hits}
            count={data.counts.hits}
            max={data.counts.hitsMax}
            amountPaise={refundPaise}
            code={activeProfile?.code ?? ''}
          />
          <OfferSheet visible={!!offer} onClose={() => setOffer(null)} profileId={profileId} entry={offer} refundPaise={refundPaise} />
        </>
      ) : null}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  grow: { flex: 2 },
  summary: { backgroundColor: colors.navy, borderRadius: radius.card, padding: 16, gap: 4, ...shadow.hero },
  summaryTitle: { fontFamily: fonts.display700, fontSize: 20, color: colors.white },
  summarySub: { fontFamily: fonts.body400, fontSize: 14, color: '#BFD0F0' },
  stats: { flexDirection: 'row', gap: 8, marginTop: 12 },
  stat: { flex: 1, minHeight: 44, backgroundColor: '#0E3D8C', borderRadius: 14, paddingVertical: 10, paddingHorizontal: 10 },
  hitStat: { borderWidth: 1.5, borderColor: 'transparent' },
  hitStatOn: { borderColor: colors.orangeRaw },
  statValue: { fontFamily: fonts.display700, fontSize: 20, color: colors.white },
  hitValue: { color: '#FFB27A' },
  statLabel: { fontFamily: fonts.body400, fontSize: 12, color: '#BFD0F0' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filter: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, justifyContent: 'center' },
  filterOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  filterText: { color: colors.ink, fontFamily: fonts.body500 },
  filterTextOn: { color: colors.white, fontFamily: fonts.body600 },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 16, gap: 8, ...shadow.card },
  offerCard: { borderWidth: 2, borderColor: colors.goldRaw },
  interviewCard: { borderWidth: 2, borderColor: colors.blue },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  eyebrowGold: { fontFamily: fonts.body700, fontSize: 12, letterSpacing: 0.6, color: colors.amber },
  eyebrowBlue: { fontFamily: fonts.body700, fontSize: 12, letterSpacing: 0.6, color: colors.blue },
  dueText: { fontFamily: fonts.body600, fontSize: 13, color: colors.crit },
  timeBig: { fontFamily: fonts.display700, fontSize: 16, color: colors.navy },
  progress: { flexDirection: 'row', gap: 6, marginVertical: 4 },
  progressStep: { flex: 1, gap: 4 },
  progressBar: { height: 5, borderRadius: 3, backgroundColor: colors.border },
  progressOn: { backgroundColor: colors.blue },
  footRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontFamily: fonts.body600, color: colors.blue },
  earlier: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 10 },
  earlierLine: { borderBottomWidth: 1, borderBottomColor: colors.border },
  dot: { width: 12, height: 12, borderRadius: 6, marginTop: 5 },
  hitRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});

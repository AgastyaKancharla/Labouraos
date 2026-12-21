import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { v3bQueryKeys, type ReferralTrack } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { Card, EmptyState, ErrorState, LoadingState, StatusChip, Text } from '@/components';
import { TabScreen } from '@/components/TabScreen';
import { useI18n, type MessageKey } from '@/i18n';
import { formatDayIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { colors, fonts, type Tone } from '@/theme';
import { ChipRow, FilterChip, kitStyles } from '../bp/kit';
import { needsNudge } from '../partner/PartnerHome';
import { shareOnWhatsApp } from '../partner/share';

type Filter = 'all' | 'nudge' | 'progress' | 'joined';
const FILTERS: Filter[] = ['all', 'nudge', 'progress', 'joined'];
const STEPS: { key: string; label: MessageKey }[] = [
  { key: 'registered', label: 'bp.people.signedUp' },
  { key: 'paid', label: 'bp.people.paid' },
  { key: 'interview', label: 'bp.people.interview' },
  { key: 'joined', label: 'bp.people.joined' },
];

/** How many of the 4 steps (Signed up › Paid › Interview › Joined) a person has reached. */
export function stepsReached(r: ReferralTrack): number {
  return { lead_sent: 0, registered: 1, paid: 2, interview: 3, joined: 4, not_joined: 3 }[r.stage];
}

export function filterMatch(r: ReferralTrack, f: Filter): boolean {
  if (f === 'all') return true;
  if (f === 'nudge') return needsNudge(r);
  if (f === 'joined') return r.stage === 'joined';
  return !needsNudge(r) && r.stage !== 'joined' && r.stage !== 'not_joined';
}

function chipFor(t: ReturnType<typeof useI18n>['t'], r: ReferralTrack): { label: string; tone: Tone } {
  if (r.stage === 'joined') {
    if (!r.earning) return { label: t('bp.people.joined'), tone: 'green' };
    const amount = rupees(r.earning.amountPaise);
    if (r.earning.status === 'paid') return { label: t('bp.people.joinedPaid', { amount }), tone: 'green' };
    // 21 Dec 2026: the bank refused the payout; still owed, never shown as nothing.
    if (r.earning.status === 'failed') return { label: t('bp.people.joinedFailed', { amount }), tone: 'tomato' };
    return { label: t('bp.people.joinedOnTheWay', { amount }), tone: 'green' };
  }
  if (r.stage === 'not_joined') return { label: t('bp.people.notJoined'), tone: 'neutral' };
  if (r.stage === 'lead_sent') return { label: t('bp.people.lead'), tone: 'neutral' };
  if (needsNudge(r)) return { label: t('bp.people.notPaid'), tone: 'amber' };
  if (r.stage === 'interview') return { label: t('bp.people.interview'), tone: 'cyan' };
  if (r.stage === 'paid') return { label: t('bp.people.paid'), tone: 'blue' };
  return { label: t('bp.people.signedUp'), tone: 'neutral' };
}

const NEXT: Record<string, MessageKey> = {
  team_will_call: 'bp.people.next.team_will_call',
  waiting_for_payment: 'bp.people.next.waiting_for_payment',
  finding_interview: 'bp.people.next.finding_interview',
  waiting_for_job: 'bp.people.next.waiting_for_job',
};

function Person({ r }: { r: ReferralTrack }) {
  const { t } = useI18n();
  const chip = chipFor(t, r);
  const reached = stepsReached(r);
  const lead = r.kind === 'lead' || r.stage === 'lead_sent';
  return (
    <Card testID={`ref-row-${r.id}`}>
      <View style={kitStyles.gap}>
        <View style={kitStyles.row}>
          <Text variant="bodyStrong" style={kitStyles.flex}>
            {r.firstName}
          </Text>
          <StatusChip label={chip.label} tone={chip.tone} />
        </View>
        {lead ? (
          <Text variant="muted">{t('bp.people.leadSub')}</Text>
        ) : (
          <View style={styles.track} accessible accessibilityLabel={t('bp.people.reached', { count: reached, total: STEPS.length })}>
            {STEPS.map((s, i) => (
              <View key={s.key} style={styles.part}>
                <View style={[styles.bar, i < reached && (r.stage === 'not_joined' ? styles.barGrey : styles.barOn)]} />
                <Text style={[styles.partText, i < reached && styles.partTextOn]}>{t(s.label)}</Text>
              </View>
            ))}
          </View>
        )}
        {needsNudge(r) ? (
          <View style={kitStyles.row}>
            <Text variant="muted" style={kitStyles.flex}>
              {t('bp.people.next.waiting_for_payment')}
            </Text>
            <Pressable onPress={() => void shareOnWhatsApp(t('bp.phome.reminderText', { name: r.firstName }))} accessibilityRole="button" style={styles.link} testID={`ref-remind-${r.id}`}>
              <Text style={styles.linkText}>{t('bp.people.remind')}</Text>
            </Pressable>
          </View>
        ) : r.next && NEXT[r.next] && !lead ? (
          <Text variant="muted">{t(NEXT[r.next]!)}</Text>
        ) : null}
        {r.referredAt ? <Text variant="tiny">{t('bp.people.since', { day: formatDayIst(r.referredAt) })}</Text> : null}
      </View>
    </Card>
  );
}

/**
 * Redesign (7 Dec 2026), partner tab "My people": everyone the partner referred and every lead he
 * sent, by first name only, with the 4-step tracker Signed up › Paid › Interview › Joined, filters,
 * and a WhatsApp reminder for someone who has not paid (he picks the person in WhatsApp).
 */
export default function Referrals() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.kind === 'referral_partner' ? activeProfile.id : null;
  const query = useQuery({ queryKey: v3bQueryKeys.referrals(profileId ?? ''), queryFn: () => api.referrals(profileId!), enabled: Boolean(profileId) });
  const [filter, setFilter] = useState<Filter>('all');
  const list = query.data ?? [];
  const rows = list.filter((r) => filterMatch(r, filter));

  return (
    <TabScreen tab="referrals" title={t('bp.tab.myPeople')} onRefresh={() => void query.refetch()} refreshing={query.isRefetching} testID="referrals">
      {!profileId ? <EmptyState message={t('v3b.partnerOnly')} /> : null}
      {profileId && query.isLoading ? <LoadingState /> : null}
      {profileId && query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {query.data ? (
        <View style={kitStyles.gap} testID="referrals-list">
          <Text variant="muted">{t('bp.people.count', { count: list.length })}</Text>
          <ChipRow>
            {FILTERS.map((f) => (
              <FilterChip
                key={f}
                label={t(`bp.people.filter.${f}` as MessageKey, { count: list.filter((r) => filterMatch(r, f)).length })}
                selected={filter === f}
                onPress={() => setFilter(f)}
                testID={`referrals-filter-${f}`}
              />
            ))}
          </ChipRow>
          {rows.length === 0 ? <EmptyState compact emoji="👋" message={t('refHome.noneYet')} /> : null}
          {rows.map((r) => (
            <Person key={r.id} r={r} />
          ))}
        </View>
      ) : null}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', gap: 4 },
  part: { flex: 1, gap: 4 },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.navy100 },
  barOn: { backgroundColor: colors.green },
  barGrey: { backgroundColor: colors.faint },
  partText: { fontFamily: fonts.body500, fontSize: 11, color: colors.faint },
  partTextOn: { color: colors.ink },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontFamily: fonts.body700, fontSize: 14, color: colors.blue },
});

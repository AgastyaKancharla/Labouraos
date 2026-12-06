import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { ProfileHome } from '@/api/types';
import { v3bQueryKeys, type ReferralStage, type ReferralTrack } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { Button, Card, EmptyState, ErrorState, LoadingState, StatusChip, Text } from '@/components';
import { Segmented } from '@/components/form';
import { useI18n, type MessageKey } from '@/i18n';
import { formatDayIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { colors } from '@/theme';
import type { Tone } from '@/theme';
import { TabScreen } from '@/components/TabScreen';

/** The five steps on each person's tracker (a lead's first step is "Lead sent"). */
const STEPS = ['shared', 'registered', 'paid', 'interview', 'joined'] as const;
const STEP_INDEX: Record<ReferralStage, number> = { lead_sent: 0, registered: 1, paid: 2, interview: 3, joined: 4, not_joined: -1 };
const STAGE_TONE: Record<ReferralStage, Tone> = { lead_sent: 'neutral', registered: 'cyan', paid: 'blue', interview: 'amber', joined: 'green', not_joined: 'neutral' };

type Filter = 'all' | 'progress' | 'joined' | 'not_joined';

export function inFilter(r: ReferralTrack, f: Filter): boolean {
  if (f === 'all') return true;
  if (f === 'joined') return r.stage === 'joined';
  if (f === 'not_joined') return r.stage === 'not_joined';
  return r.stage !== 'joined' && r.stage !== 'not_joined';
}

/** WhatsApp with a ready reminder; no Laboura number is ever put in it. */
export function remindUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

function Tracker({ r }: { r: ReferralTrack }) {
  const { t } = useI18n();
  const reached = STEP_INDEX[r.stage];
  return (
    <View style={styles.track} accessibilityLabel={t(`refTrack.stage.${r.stage}`)} testID={`ref-track-steps-${r.id}`}>
      {STEPS.map((step, i) => {
        const done = reached >= i;
        const label = i === 0 && r.kind === 'lead' ? t('refTrack.stage.lead_sent') : t(`refTrack.step.${step}`);
        return (
          <View key={step} style={styles.step}>
            <View style={[styles.dot, done ? styles.dotOn : null, r.stage === 'not_joined' ? styles.dotOff : null]} />
            <Text variant="small" style={done ? styles.stepOn : styles.stepOff} numberOfLines={2}>
              {label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function Row({ r, reward }: { r: ReferralTrack; reward: number }) {
  const { t } = useI18n();
  const nextKey = r.next ? (`refTrack.next.${r.next}` as MessageKey) : null;
  const next = nextKey && t(nextKey) !== nextKey ? t(nextKey) : null;
  const inProgress = r.stage !== 'joined' && r.stage !== 'not_joined' && r.kind !== 'lead';
  return (
    <View style={styles.row} testID={`ref-track-${r.id}`}>
      <View style={styles.rowHead}>
        <View style={styles.flex}>
          <Text variant="bodyStrong">
            {r.firstName}
            {r.kind === 'business' ? ` · ${t('refTrack.business')}` : r.kind === 'lead' ? ` · ${t('refTrack.lead')}` : ''}
          </Text>
          {r.referredAt ? <Text variant="muted">{t('refTrack.referredOn', { day: formatDayIst(r.referredAt) })}</Text> : null}
        </View>
        <StatusChip label={t(`refTrack.stage.${r.stage}`)} tone={STAGE_TONE[r.stage]} />
      </View>
      {r.stage !== 'not_joined' ? <Tracker r={r} /> : null}
      {next ? <Text variant="small">{next}</Text> : null}
      {r.earning ? (
        <Text variant="small" testID={`ref-track-earning-${r.id}`}>
          {r.earning.status === 'paid' ? t('refTrack.earnedPaid', { amount: rupees(r.earning.amountPaise) }) : t('refTrack.earned', { amount: rupees(r.earning.amountPaise) })}
        </Text>
      ) : r.stage !== 'not_joined' && r.kind === 'job_seeker' ? (
        <Text variant="small">{t('refTrack.earned', { amount: rupees(reward) })}</Text>
      ) : null}
      {inProgress ? (
        <Button
          label={t('refTrack.remind')}
          variant="secondary"
          onPress={() => void Linking.openURL(remindUrl(t('refTrack.remindText', { name: r.firstName })))}
          testID={`ref-track-remind-${r.id}`}
        />
      ) : null}
    </View>
  );
}

/**
 * v3 (6 Dec 2026), partner tab "My referrals": every person sent, with a five-step tracker
 * (shared → registered → paid → interview → joined), what happens next, the ₹150 (the server's
 * amount) once joined, a filter, and a ready WhatsApp reminder for people still on the way.
 */
export default function Referrals() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const client = useQueryClient();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.kind === 'referral_partner' ? activeProfile.id : null;
  const refs = useQuery({ queryKey: v3bQueryKeys.referrals(profileId ?? ''), queryFn: () => api.referrals(profileId!), enabled: Boolean(profileId) });
  const [filter, setFilter] = useState<Filter>('all');
  const home = profileId ? client.getQueryData<ProfileHome>(queryKeys.home(profileId)) : undefined;
  const reward = home?.kind === 'referral_partner' && home.money.rewardPaise ? home.money.rewardPaise : 15_000;
  const list = (refs.data ?? []).filter((r) => inFilter(r, filter));

  return (
    <TabScreen tab="referrals" title={t('refTrack.title')} onRefresh={() => void refs.refetch()} refreshing={refs.isRefetching} testID="referrals">
      {!profileId ? <EmptyState message={t('v3b.partnerOnly')} /> : null}
      {profileId && refs.isLoading ? <LoadingState /> : null}
      {profileId && refs.isError ? <ErrorState error={refs.error} onRetry={() => void refs.refetch()} /> : null}
      {refs.data ? (
        <Card title={t('refTrack.title')} accent="orange" testID="referrals-list">
          <Text variant="muted">{t('refTrack.intro', { amount: rupees(reward) })}</Text>
          <Segmented
            value={filter}
            options={[
              { value: 'all', label: t('refTrack.filterAll') },
              { value: 'progress', label: t('refTrack.filterProgress') },
              { value: 'joined', label: t('refTrack.filterJoined') },
              { value: 'not_joined', label: t('refTrack.filterNotJoined') },
            ]}
            onChange={setFilter}
            testID="referrals-filter"
          />
          {refs.data.length === 0 ? <EmptyState compact emoji="🤝" message={t('refTrack.none')} /> : null}
          {refs.data.length > 0 && list.length === 0 ? <EmptyState compact emoji="🔍" message={t('refTrack.noneHere')} /> : null}
          {list.map((r, i) => (
            <View key={r.id} style={i > 0 ? styles.divider : null}>
              <Row r={r} reward={reward} />
            </View>
          ))}
        </Card>
      ) : null}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { paddingVertical: 12, gap: 8 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  track: { flexDirection: 'row', gap: 4 },
  step: { flex: 1, alignItems: 'center', gap: 4 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: colors.border, backgroundColor: colors.surface },
  dotOn: { backgroundColor: colors.blue, borderColor: colors.blue },
  dotOff: { opacity: 0.5 },
  stepOn: { color: colors.navy, textAlign: 'center' },
  stepOff: { color: colors.soft, textAlign: 'center' },
});

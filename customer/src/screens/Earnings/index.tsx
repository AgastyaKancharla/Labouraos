import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { ProfileHome } from '@/api/types';
import { v3bQueryKeys } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { Banner, Button, Card, EmptyState, ErrorState, ListRow, LoadingState, StatGrid, StatTile, StatusChip, Text } from '@/components';
import { formatDateKey } from '@/components/form';
import { useI18n } from '@/i18n';
import { formatDayIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { TabScreen } from '@/components/TabScreen';

/** TDS on commission starts above ₹20,000 a year (194H); the note shows a little before that. */
export const TAX_LIMIT_PAISE = 2_000_000;
export const TAX_NOTE_FROM_PAISE = 1_500_000;

/**
 * v3 (6 Dec 2026), partner tab "Earnings": due, approved and paid this year in big numbers, one
 * statement line per person who joined, where the money goes (masked) with "Change UPI ID" (the
 * payout link flow; the server's 48-hour wait), and the tax note at the right amount.
 */
export default function Earnings() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const client = useQueryClient();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.kind === 'referral_partner' ? activeProfile.id : null;
  const earnings = useQuery({ queryKey: v3bQueryKeys.earnings(profileId ?? ''), queryFn: () => api.earnings(profileId!), enabled: Boolean(profileId) });
  const home = profileId ? client.getQueryData<ProfileHome>(queryKeys.home(profileId)) : undefined;
  const reward = home?.kind === 'referral_partner' && home.money.rewardPaise ? home.money.rewardPaise : 15_000;
  const e = earnings.data;

  return (
    <TabScreen tab="earnings" title={t('earn.title')} onRefresh={() => void earnings.refetch()} refreshing={earnings.isRefetching} testID="earnings">
      {!profileId ? <EmptyState message={t('v3b.partnerOnly')} /> : null}
      {profileId && earnings.isLoading ? <LoadingState /> : null}
      {profileId && earnings.isError ? <ErrorState error={earnings.error} onRetry={() => void earnings.refetch()} /> : null}
      {e ? (
        <>
          <StatGrid>
            <StatTile label={t('earn.due')} value={rupees(e.duePaise)} accent="gold" icon="clock" testID="earn-due" />
            <StatTile label={t('earn.approved')} value={rupees(e.approvedPaise)} accent="cyan" icon="check" testID="earn-approved" />
            <StatTile label={t('earn.paidYear')} value={rupees(e.paidThisYearPaise)} accent="good" icon="rupee" testID="earn-paid" />
          </StatGrid>
          <Text variant="muted">{t('earn.rule', { amount: rupees(reward) })}</Text>
          {e.paidThisYearPaise >= TAX_NOTE_FROM_PAISE ? (
            <Banner tone="info" message={t('earn.taxNote', { amount: rupees(e.paidThisYearPaise), limit: rupees(TAX_LIMIT_PAISE) })} testID="earn-tax" />
          ) : null}

          <Card title={t('earn.statement')} accent="good" testID="earn-statement">
            {e.lines.length === 0 ? <EmptyState compact emoji="💰" message={t('earn.none')} /> : null}
            {e.lines.map((l, i) => (
              <ListRow
                key={`${l.firstName}-${i}`}
                title={`${l.firstName} · ${rupees(l.amountPaise)}`}
                subtitle={[
                  l.joinedOn ? t('earn.joinedOn', { day: formatDateKey(l.joinedOn) }) : null,
                  l.status === 'paid' && l.paidAt ? t('earn.paidOn', { day: formatDayIst(l.paidAt), ref: l.referenceLast4 ?? '—' }) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                trailing={<StatusChip label={t(`earn.status.${l.status}`)} tone={l.status === 'paid' ? 'green' : l.status === 'approved' ? 'cyan' : 'amber'} />}
                last={i === e.lines.length - 1}
                testID={`earn-line-${i}`}
              />
            ))}
          </Card>

          <Card title={t('earn.payTo')} accent="royal" testID="earn-payout">
            <View style={styles.gap}>
              {e.payoutDetails ? <Text variant="bodyStrong" testID="earn-payout-masked">{e.payoutDetails.masked}</Text> : <Text variant="muted" testID="earn-payout-missing">{t('earn.noPayout')}</Text>}
              {e.changePendingUntil ? <Banner tone="info" message={t('earn.changePending', { day: formatDayIst(e.changePendingUntil) })} testID="earn-change-pending" /> : null}
              <Text variant="small">{t('earn.changeRule')}</Text>
              <Button label={e.payoutDetails ? t('earn.change') : t('earn.add')} variant="secondary" onPress={() => router.push(routes.payout)} testID="earn-change" />
            </View>
          </Card>
        </>
      ) : null}
    </TabScreen>
  );
}

const styles = StyleSheet.create({ gap: { gap: 10 } });

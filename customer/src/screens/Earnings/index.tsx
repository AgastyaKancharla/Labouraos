import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { ProfileHome } from '@/api/types';
import { v3bQueryKeys } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { Banner, Button, Card, EmptyState, ErrorState, ListRow, LoadingState, StatusChip, Text } from '@/components';
import { formatDateKey } from '@/components/form';
import { useI18n } from '@/i18n';
import { formatDayIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { TabScreen } from '@/components/TabScreen';
import { NavyText, NavyTop, Overlap } from '../bp/kit';
import { PayoutChangeCancel } from '../shared/PayoutChangeCancel';

/** TDS on commission starts above ₹20,000 a year (194H); the note shows a little before that. */
export const TAX_LIMIT_PAISE = 2_000_000;
export const TAX_NOTE_FROM_PAISE = 1_500_000;

/**
 * v3 (6 Dec 2026), partner tab "Earnings": due, approved and paid this year in big numbers, one
 * statement line per person who joined, where the money goes (masked) with "Change UPI ID" (the
 * payout link flow; the server's 48-hour wait), and the tax note at the right amount. A payout the
 * bank refused stays with its amount as "Payment failed — check your UPI details" (21 Dec 2026).
 * A change still in its 48-hour wait can be cancelled here, with the PIN or a code (21 Dec 2026).
 */
export default function Earnings() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const client = useQueryClient();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.kind === 'referral_partner' ? activeProfile.id : null;
  const earnings = useQuery({ queryKey: v3bQueryKeys.earnings(profileId ?? ''), queryFn: () => api.earnings(profileId!), enabled: Boolean(profileId) });
  const home = profileId ? client.getQueryData<ProfileHome>(queryKeys.home(profileId)) : undefined;
  // The reward is the server's setting (Home's money.rewardPaise); without it the rule line is left out.
  const reward = home?.kind === 'referral_partner' && home.money.rewardPaise ? home.money.rewardPaise : null;
  const e = earnings.data;

  return (
    <TabScreen tab="earnings" title={t('earn.title')} flat onRefresh={() => void earnings.refetch()} refreshing={earnings.isRefetching} testID="earnings">
      {!profileId ? <EmptyState message={t('v3b.partnerOnly')} /> : null}
      {profileId && earnings.isLoading ? <LoadingState /> : null}
      {profileId && earnings.isError ? <ErrorState error={earnings.error} onRetry={() => void earnings.refetch()} /> : null}
      {e ? (
        <>
          <NavyTop testID="earn-top">
            <View style={styles.tiles}>
              <View style={styles.flex} testID="earn-paid" accessible accessibilityLabel={`${t('earn.paidYear')}: ${rupees(e.paidThisYearPaise)}`}>
                <NavyText variant="label">{t('earn.paidYear')}</NavyText>
                <NavyText variant="big">{rupees(e.paidThisYearPaise)}</NavyText>
              </View>
              <View style={styles.flex} testID="earn-due" accessible accessibilityLabel={`${t('bp.money.onTheWay')}: ${rupees(e.duePaise + e.approvedPaise)}`}>
                <NavyText variant="label">{t('bp.money.onTheWay')}</NavyText>
                <NavyText variant="big">{rupees(e.duePaise + e.approvedPaise)}</NavyText>
              </View>
            </View>
            <NavyText variant="label">{t('bp.earn.finance')}</NavyText>
          </NavyTop>
          <Overlap>
            <View style={styles.gap}>
              {e.failedPaise > 0 ? <Banner tone="error" message={t('earn.failedBanner', { amount: rupees(e.failedPaise) })} testID="earn-failed" /> : null}
              <Card testID="earn-payout">
                <View style={styles.gap}>
                  <Text variant="muted">{t('bp.earn.payTo')}</Text>
                  {e.payoutDetails ? (
                    <View style={styles.row}>
                      <View style={styles.flex}>
                        <Text variant="label">{e.payoutDetails.type === 'bank' ? t('pay.bank') : 'UPI'}</Text>
                        <Text variant="bodyStrong" testID="earn-payout-masked">
                          {e.payoutDetails.masked}
                        </Text>
                      </View>
                      {e.changePendingUntil ? null : <StatusChip label={t('bp.earn.inUse')} tone="green" />}
                    </View>
                  ) : (
                    <Text variant="muted" testID="earn-payout-missing">
                      {t('earn.noPayout')}
                    </Text>
                  )}
                  {e.changePendingUntil ? <Banner tone="info" message={t('earn.changePending', { day: formatDayIst(e.changePendingUntil) })} testID="earn-change-pending" /> : null}
                  {profileId ? <PayoutChangeCancel profileId={profileId} cancellable={Boolean(e.changeCancellable)} onCancelled={() => void earnings.refetch()} testID="earn-cancel-change" /> : null}
                  <Text variant="small">{t('earn.changeRule')}</Text>
                  <Button label={e.payoutDetails ? t('earn.change') : t('earn.add')} variant="secondary" onPress={() => router.push(routes.payout)} testID="earn-change" />
                </View>
              </Card>
              {e.paidThisYearPaise >= TAX_NOTE_FROM_PAISE ? (
                <Banner tone="info" message={t('earn.taxNote', { amount: rupees(e.paidThisYearPaise), limit: rupees(TAX_LIMIT_PAISE) })} testID="earn-tax" />
              ) : null}

              <Card title={t('earn.statement')} testID="earn-statement">
                {e.lines.length === 0 ? <EmptyState compact emoji="💰" message={t('earn.none')} /> : null}
                {e.lines.map((l, i) => (
                  <ListRow
                    key={`${l.firstName}-${i}`}
                    title={t('bp.earn.joinedJob', { name: l.firstName })}
                    subtitle={[
                      l.joinedOn ? formatDateKey(l.joinedOn) : null,
                      t(`earn.status.${l.status}`),
                      l.status === 'paid' && l.paidAt ? t('earn.paidOn', { day: formatDayIst(l.paidAt), ref: l.referenceLast4 ?? '—' }) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    trailing={<Text variant="bodyStrong">{rupees(l.amountPaise)}</Text>}
                    last={i === e.lines.length - 1}
                    testID={`earn-line-${i}`}
                  />
                ))}
              </Card>
              {reward !== null ? <Text variant="muted">{t('earn.rule', { amount: rupees(reward) })}</Text> : null}
            </View>
          </Overlap>
        </>
      ) : null}
    </TabScreen>
  );
}

const styles = StyleSheet.create({ gap: { gap: 12 }, flex: { flex: 1 }, row: { flexDirection: 'row', alignItems: 'center', gap: 10 }, tiles: { flexDirection: 'row', gap: 12 } });

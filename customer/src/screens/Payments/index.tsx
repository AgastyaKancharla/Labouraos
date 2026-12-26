import type { ReactNode } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { linkPagesBaseUrl } from '@/api/config';
import { queryKeys } from '@/api/queryClient';
import type { PaymentsView } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Button, Card, EmptyState, ErrorState, ListRow, LoadingState, Screen, StatusChip, TabScreen, Text } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { formatDayIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { openSecureSheet } from '@/sheet/openSheet';
import { JobSeekerMoney, PaidHero } from './JobSeekerMoney';
import { PayoutChangeCancel } from '../shared/PayoutChangeCancel';

const KIND_LABEL: Record<string, MessageKey> = {
  job_seeker_fee: 'pay.kind.job_seeker_fee',
  first_hire: 'pay.kind.first_hire',
  placement_fee: 'pay.kind.placement_fee',
  guarantee_upgrade: 'pay.kind.guarantee_upgrade',
  replacement_upgrade: 'pay.kind.replacement_upgrade',
  refund: 'pay.kind.refund',
};

const REFUND_TONE: Record<string, 'amber' | 'cyan' | 'green' | 'neutral'> = { due: 'amber', approved: 'cyan', paid: 'green' };

/** Opens a receipt, an invoice or a pay page: the secure sheet for Laboura's own pages, else the browser. */
async function openPage(url: string): Promise<void> {
  try {
    await openSecureSheet(url);
  } catch {
    await Linking.openURL(url).catch(() => undefined);
  }
}

function Shell({ tab, title, children, onRefresh, refreshing }: { tab: boolean; title: string; children: ReactNode; onRefresh: () => void; refreshing: boolean }) {
  if (tab) {
    return (
      <TabScreen tab="payments" title={title} onRefresh={onRefresh} refreshing={refreshing} testID="payments">
        {children}
      </TabScreen>
    );
  }
  return (
    <View style={styles.flex} testID="payments">
      <AppHeader title={title} onBack={() => router.back()} showAccountActions />
      <Screen onRefresh={onRefresh} refreshing={refreshing}>
        {children}
      </Screen>
    </View>
  );
}

/**
 * App v3 (6 Dec 2026): Payments — what is due now (with Pay), what was paid
 * (date, how, reference ending, receipt and invoice), refunds and where
 * Laboura sends money. A job seeker's tab; a business owner opens it from Me.
 */
export default function Payments() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const client = useQueryClient();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.id ?? '';
  const isJobSeeker = activeProfile?.kind === 'job_seeker';
  const query = useQuery({ queryKey: queryKeys.payments(profileId), queryFn: () => api.payments(profileId), enabled: !!profileId });
  const data: PaymentsView | undefined = query.data;
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId && isJobSeeker });
  const js = home.data?.kind === 'job_seeker' ? home.data : undefined;

  const pay = async (due: PaymentsView['due'][number]) => {
    if (due.kind === 'job_seeker_fee') return router.push(routes.verify('registration', profileId));
    if (due.kind === 'first_hire' || due.kind === 'guarantee_upgrade') return router.push(routes.firstHire);
    if (due.payPageToken) {
      await openPage(`${linkPagesBaseUrl()}/p/fee/${encodeURIComponent(due.payPageToken)}`);
      await client.invalidateQueries({ queryKey: queryKeys.payments(profileId) });
    }
  };

  return (
    <Shell tab={isJobSeeker} title={t('tabs.payments')} onRefresh={() => void query.refetch()} refreshing={query.isRefetching}>
      {query.isLoading ? <LoadingState /> : null}
      {query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {data ? (
        <>
          {isJobSeeker ? <PaidHero data={data} js={js} /> : null}
          {data.due.length ? (
            <Card title={t('pay.dueTitle')} accent="orange" testID="payments-due">
              <View style={styles.gap}>
                {data.due.map((d) => (
                  <View key={d.id} style={styles.gap} testID={`payments-due-${d.id}`}>
                    <Text variant="h2">{rupees(d.amountPaise)}</Text>
                    <Text>{KIND_LABEL[d.kind] ? t(KIND_LABEL[d.kind]) : d.label}</Text>
                    {d.checking ? (
                      // 21 Dec 2026: he says he paid — never "Pay now" while we check it with the bank.
                      <>
                        <Banner tone="info" title={t('jsfix.checkingTitle')} message={t('jsfix.checkingBody')} testID={`payments-checking-${d.id}`} />
                        <Button label={t('jsfix.seePayment')} variant="secondary" onPress={() => void pay(d)} testID={`payments-see-${d.id}`} />
                      </>
                    ) : (
                      <Button label={t('pay.payNow')} onPress={() => void pay(d)} testID={`payments-pay-${d.id}`} />
                    )}
                  </View>
                ))}
              </View>
            </Card>
          ) : null}

          {isJobSeeker ? <JobSeekerMoney data={data} js={js} profileId={profileId} onChanged={() => void query.refetch()} /> : null}

          {!isJobSeeker ? (
          <>
          <Card title={t('pay.paidTitle')} accent="good" testID="payments-paid">
            {data.paid.length === 0 ? (
              <EmptyState compact emoji="🧾" message={t('pay.paidNone')} />
            ) : (
              data.paid.map((p, i) => (
                <View key={p.id} style={styles.item} testID={`payments-paid-${p.id}`}>
                  <ListRow
                    title={`${rupees(p.amountPaise)} · ${KIND_LABEL[p.kind] ? t(KIND_LABEL[p.kind]) : p.kind}`}
                    subtitle={[formatDayIst(p.paidAt), p.method ? t('pay.method', { method: p.method.toUpperCase() }) : null, p.referenceLast4 ? t('pay.ref', { last4: p.referenceLast4 }) : null].filter(Boolean).join(' · ')}
                    trailing={<StatusChip label={t('pay.paidChip')} tone="green" icon="check" />}
                    last={i === data.paid.length - 1 && !p.receiptUrl && !p.invoiceUrl}
                  />
                  {p.receiptUrl || p.invoiceUrl ? (
                    <View style={styles.row}>
                      {p.receiptUrl ? <Button label={t('pay.receipt')} variant="secondary" onPress={() => void openPage(p.receiptUrl as string)} testID={`payments-receipt-${p.id}`} /> : null}
                      {p.invoiceUrl ? <Button label={t('pay.invoice')} variant="secondary" onPress={() => void openPage(p.invoiceUrl as string)} testID={`payments-invoice-${p.id}`} /> : null}
                    </View>
                  ) : null}
                </View>
              ))
            )}
          </Card>

          {data.refunds.length ? (
            <Card title={t('pay.refundsTitle')} accent="cyan" testID="payments-refunds">
              {data.refunds.map((r, i) => (
                <ListRow
                  key={r.id}
                  title={rupees(r.amountPaise)}
                  subtitle={
                    r.status === 'paid' && r.paidAt
                      ? [t('pay.refundPaidOn', { day: formatDayIst(r.paidAt) }), r.referenceLast4 ? t('pay.ref', { last4: r.referenceLast4 }) : null].filter(Boolean).join(' · ')
                      : r.dueBy
                        ? t('pay.refundBy', { day: formatDayIst(r.dueBy) })
                        : t('pay.refundChecking')
                  }
                  trailing={<StatusChip label={t(`payout.${r.status}` as MessageKey)} tone={REFUND_TONE[r.status] ?? 'neutral'} />}
                  last={i === data.refunds.length - 1}
                  testID={`payments-refund-${r.id}`}
                />
              ))}
            </Card>
          ) : null}

          {activeProfile?.kind === 'business' && (activeProfile.businessRole ?? 'owner') === 'owner' ? (
            <Card title={t('payout.menu')} accent="navy" testID="payments-payout">
              <View style={styles.gap}>
                <Text testID="payments-payout-saved">{data.payoutDetails ? t('pay.payoutSaved', { type: data.payoutDetails.type === 'upi' ? 'UPI' : t('pay.bank'), masked: data.payoutDetails.masked }) : t('pay.payoutNone')}</Text>
                <Button label={t('payout.open')} variant="secondary" onPress={() => router.push(routes.payout)} testID="payments-payout-change" />
                <PayoutChangeCancel profileId={profileId} cancellable={Boolean(data.payoutDetails?.changeCancellable)} onCancelled={() => void query.refetch()} testID="payments-cancel-change" />
              </View>
            </Card>
          ) : null}
          </>
          ) : null}
        </>
      ) : null}
    </Shell>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingBottom: 10 },
  item: { gap: 4 },
});

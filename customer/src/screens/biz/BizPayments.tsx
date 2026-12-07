import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { PaymentsView } from '@/api/types';
import { v3bQueryKeys } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Button, Card, EmptyState, ErrorState, Icon, LoadingState, Screen, StatusChip, Text } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { formatDayIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { openSecureSheet } from '@/sheet/openSheet';
import { colors } from '@/theme';
import { ChipRow, FilterChip, NavyText, NavyTop, Overlap, kitStyles } from '../bp/kit';
import { openPayPage } from './BizSelected';

type Filter = 'all' | 'receipts' | 'invoices';
type Paid = PaymentsView['paid'][number];

const KIND: Record<string, MessageKey> = {
  first_hire: 'pay.kind.first_hire',
  placement_fee: 'pay.kind.placement_fee',
  guarantee_upgrade: 'pay.kind.guarantee_upgrade',
  replacement_upgrade: 'pay.kind.replacement_upgrade',
  refund: 'pay.kind.refund',
};

async function openDoc(url: string) {
  try {
    await openSecureSheet(url);
  } catch {
    await Linking.openURL(url).catch(() => undefined);
  }
}

/** "November 2026" in IST, the month a payment is listed under. */
function monthOf(iso: string): string {
  return new Date(Date.parse(iso) + 330 * 60_000).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Redesign (7 Dec 2026), business Payments: what is due now (Pay opens the fee's pay page, the
 * first hire its own screen), then receipts and invoices by month (each opens the signed copy) and
 * refunds. GET /me/profiles/:id/payments (owner only). Amounts are the server's.
 */
export default function BizPayments() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const client = useQueryClient();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.kind === 'business' ? activeProfile.id : null;
  const query = useQuery({ queryKey: queryKeys.payments(profileId ?? ''), queryFn: () => api.payments(profileId!), enabled: Boolean(profileId) });
  const agreement = useQuery({ queryKey: v3bQueryKeys.agreement(profileId ?? ''), queryFn: () => api.agreement(profileId!), enabled: Boolean(profileId), retry: false });
  const [filter, setFilter] = useState<Filter>('all');
  const data = query.data;
  const dueTotal = (data?.due ?? []).reduce((a, d) => a + d.amountPaise, 0);
  const label = (kind: string, fallback: string) => (KIND[kind] ? t(KIND[kind]!) : fallback);

  const pay = async (d: PaymentsView['due'][number]) => {
    if (d.kind === 'first_hire' || d.kind === 'guarantee_upgrade') return router.push(routes.firstHire);
    if (d.payPageToken && profileId) {
      await openPayPage(d.payPageToken);
      await client.invalidateQueries({ queryKey: queryKeys.payments(profileId) });
    }
  };

  const paid = (data?.paid ?? []).filter((p) => (filter === 'invoices' ? Boolean(p.invoiceUrl) : filter === 'receipts' ? Boolean(p.receiptUrl) : true));
  const months: { month: string; rows: Paid[] }[] = [];
  for (const p of paid) {
    const m = monthOf(p.paidAt);
    const group = months.find((g) => g.month === m);
    if (group) group.rows.push(p);
    else months.push({ month: m, rows: [p] });
  }
  const gst = agreement.data?.summary.gstPercent;

  return (
    <View style={styles.flex} testID="biz-payments">
      <AppHeader title={t('bp.pay.title')} onBack={() => router.back()} showAccountActions flat />
      <Screen onRefresh={() => void query.refetch()} refreshing={query.isRefetching}>
        <NavyTop testID="biz-payments-top">
          <NavyText variant="big" testID="biz-payments-due-total">{rupees(dueTotal)}</NavyText>
          <NavyText>{dueTotal > 0 ? t('bp.pay.dueNow') : t('bp.pay.nothingDue')}</NavyText>
          <NavyText variant="label">{t('bp.pay.rule')}</NavyText>
        </NavyTop>
        <Overlap>
          <View style={kitStyles.gap}>
            {!profileId ? <EmptyState message={t('v3b.businessOnly')} /> : null}
            {query.isLoading ? <LoadingState /> : null}
            {query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
            {(data?.due ?? []).map((d) => (
              <Card key={d.id} testID={`biz-payments-due-${d.id}`}>
                <View style={kitStyles.row}>
                  <View style={kitStyles.flex}>
                    <Text variant="bodyStrong">{d.label || label(d.kind, d.kind)}</Text>
                    <Text variant="muted">{t('bp.pay.dueRow', { what: label(d.kind, d.kind) })}</Text>
                  </View>
                  <Text variant="h2">{rupees(d.amountPaise)}</Text>
                </View>
                {d.payPageToken || d.kind === 'first_hire' || d.kind === 'guarantee_upgrade' ? (
                  <Button label={t('bp.pay.pay')} onPress={() => void pay(d)} style={styles.top} testID={`biz-payments-pay-${d.id}`} />
                ) : (
                  <Text variant="muted">{t('bp.sel.linkBySms')}</Text>
                )}
              </Card>
            ))}

            {data ? (
              <>
                <ChipRow>
                  {(['all', 'receipts', 'invoices'] as Filter[]).map((f) => (
                    <FilterChip key={f} label={t(`bp.pay.filter.${f}` as MessageKey)} selected={filter === f} onPress={() => setFilter(f)} testID={`biz-payments-filter-${f}`} />
                  ))}
                </ChipRow>
                {months.length === 0 ? <EmptyState compact emoji="🧾" message={t('pay.paidNone')} /> : null}
                {months.map((g) => (
                  <View key={g.month} style={kitStyles.gap6}>
                    <Text variant="label">{g.month}</Text>
                    <Card>
                      {g.rows.map((p, i) => {
                        const url = filter === 'receipts' ? p.receiptUrl : (p.invoiceUrl ?? p.receiptUrl);
                        const doc = filter === 'receipts' || !p.invoiceUrl ? t('bp.pay.receipt') : t('bp.pay.invoice');
                        return (
                          <Pressable
                            key={p.id}
                            disabled={!url}
                            onPress={() => url && void openDoc(url)}
                            accessibilityRole={url ? 'button' : undefined}
                            style={[styles.row, i > 0 && styles.divider]}
                            testID={`biz-payments-paid-${p.id}`}
                          >
                            <View style={styles.icon}>
                              <Icon name="doc" size={18} color={colors.blue} />
                            </View>
                            <View style={kitStyles.flex}>
                              <Text variant="bodyStrong">{label(p.kind, p.kind)}</Text>
                              <Text variant="muted">
                                {[formatDayIst(p.paidAt), p.method ? p.method.toUpperCase() : null, p.referenceLast4 ? t('pay.ref', { last4: p.referenceLast4 }) : null, url ? doc : null].filter(Boolean).join(' · ')}
                              </Text>
                            </View>
                            <Text variant="bodyStrong">{rupees(p.amountPaise)}</Text>
                          </Pressable>
                        );
                      })}
                    </Card>
                  </View>
                ))}
                {data.refunds.length ? (
                  <Card title={t('pay.refundsTitle')} testID="biz-payments-refunds">
                    {data.refunds.map((r) => (
                      <View key={r.id} style={styles.row} testID={`biz-payments-refund-${r.id}`}>
                        <Text style={kitStyles.flex}>{rupees(r.amountPaise)}</Text>
                        <StatusChip label={t(`payout.${r.status}` as MessageKey)} tone={r.status === 'paid' ? 'green' : 'amber'} />
                      </View>
                    ))}
                  </Card>
                ) : null}
                <Text variant="muted" testID="biz-payments-foot">
                  {[gst === 0 ? t('bp.pay.gstNone') : null, t('bp.pay.foot')].filter(Boolean).join(' ')}
                </Text>
              </>
            ) : null}
          </View>
        </Overlap>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.blue100, alignItems: 'center', justifyContent: 'center' },
});

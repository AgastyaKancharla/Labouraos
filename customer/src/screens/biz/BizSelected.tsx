import { Linking, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { linkPagesBaseUrl } from '@/api/config';
import { queryKeys } from '@/api/queryClient';
import type { PaymentsView } from '@/api/types';
import { v3bQueryKeys } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Button, Card, EmptyState, ErrorState, Icon, LoadingState, Screen, Text } from '@/components';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { openSecureSheet } from '@/sheet/openSheet';
import { colors } from '@/theme';
import { ValueRow, kitStyles } from '../bp/kit';

type Due = PaymentsView['due'][number];

/** The pay page of a fee (INF-1: only a request with a page token has one). */
export function payPageUrl(token: string): string {
  return `${linkPagesBaseUrl()}/p/fee/${encodeURIComponent(token)}`;
}

export async function openPayPage(token: string): Promise<void> {
  const url = payPageUrl(token);
  try {
    await openSecureSheet(url);
  } catch {
    await Linking.openURL(url).catch(() => undefined);
  }
}

/**
 * Redesign (7 Dec 2026), "X is selected — pay the fee": the amount due (payments `due[]`), the
 * 24-hour note, the salary and the fee and GST rates from the server (the signed agreement, else
 * the first-hire status) and what the guarantee includes. Pay opens the fee's own pay page
 * `/p/fee/<payPageToken>` (UPI or card there). Nothing here is worked out by the app.
 */
export default function BizSelected() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const client = useQueryClient();
  const { activeProfile } = useAuth();
  const { placementId } = useLocalSearchParams<{ placementId?: string }>();
  const profileId = activeProfile?.kind === 'business' ? activeProfile.id : null;
  const enabled = Boolean(profileId);
  const payments = useQuery({ queryKey: queryKeys.payments(profileId ?? ''), queryFn: () => api.payments(profileId!), enabled });
  const staff = useQuery({ queryKey: v3bQueryKeys.staff(profileId ?? ''), queryFn: () => api.staff(profileId!), enabled });
  const agreement = useQuery({ queryKey: v3bQueryKeys.agreement(profileId ?? ''), queryFn: () => api.agreement(profileId!), enabled, retry: false });
  const firstHire = useQuery({ queryKey: queryKeys.firstHire(profileId ?? ''), queryFn: () => api.firstHire(profileId!), enabled, retry: false });

  const person = placementId ? staff.data?.find((s) => s.placementId === placementId) : staff.data?.find((s) => s.state === 'fee_due');
  const fees: Due[] = (payments.data?.due ?? []).filter((d) => d.kind === 'placement_fee' || d.kind === 'replacement_upgrade');
  const a = agreement.data?.summary;
  const fh = firstHire.data;
  const percent = a?.placementFeePercent ?? fh?.laterHireFeePercent ?? null;
  const gst = a?.gstPercent ?? fh?.gstPercent ?? null;
  const days = a?.guaranteeDays ?? fh?.guarantee.windowDays ?? null;
  const replacements = a?.freeReplacements ?? fh?.guarantee.freeReplacements ?? null;
  const refundDays = a?.replacementRefundDays ?? fh?.guarantee.searchDays ?? null;
  const starter = person?.guarantee?.plan === 'starter';

  const pay = async (d: Due) => {
    if (!d.payPageToken || !profileId) return;
    await openPayPage(d.payPageToken);
    await client.invalidateQueries({ queryKey: queryKeys.payments(profileId) });
    await client.invalidateQueries({ queryKey: v3bQueryKeys.staff(profileId) });
  };

  const header = <AppHeader title={person ? t('bp.sel.title', { name: person.firstName }) : t('bp.sel.titleAny')} onBack={() => router.back()} showAccountActions />;
  let body;
  if (!profileId) body = <EmptyState message={t('v3b.businessOnly')} />;
  else if (payments.isLoading || staff.isLoading) body = <LoadingState />;
  else if (payments.isError) body = <ErrorState error={payments.error} onRetry={() => void payments.refetch()} />;
  else {
    body = (
      <View style={kitStyles.gap}>
        {person ? <Text variant="muted">{[person.trade, person.vacancyCode].filter(Boolean).join(' · ')}</Text> : null}
        {fees.length === 0 ? (
          <Card testID="biz-sel-none">
            <Text variant="muted">{starter ? t('bp.sel.coveredByFirstHire') : t('bp.sel.nothingDue')}</Text>
          </Card>
        ) : null}
        {fees.map((d) => (
          <Card key={d.id} testID={`biz-sel-due-${d.id}`}>
            <View style={kitStyles.gap}>
              <Text variant="label" color={colors.crit}>
                {t('bp.sel.within24')}
              </Text>
              <Text variant="h1" testID={`biz-sel-amount-${d.id}`}>
                {rupees(d.amountPaise)}
              </Text>
              {fees.length > 1 && d.label ? <Text variant="bodyStrong">{d.label}</Text> : null}
              <Text variant="muted">{person ? t('bp.sel.joiningAfter', { name: person.firstName }) : t('bp.sel.joiningAfterAny')}</Text>
              <View style={kitStyles.divider}>
                {person?.salaryPaise ? <ValueRow label={t('bp.sel.salary')} value={rupees(person.salaryPaise)} testID="biz-sel-salary" /> : null}
                {percent !== null && d.kind === 'placement_fee' ? <ValueRow label={t('bp.sel.feeRule')} value={t('bp.sel.percentOfSalary', { percent })} testID="biz-sel-percent" /> : null}
                {gst !== null ? <ValueRow label={t('bp.sel.gst')} value={gst === 0 ? t('bp.sel.gstNone') : t('bp.sel.gstPercent', { percent: gst })} testID="biz-sel-gst" /> : null}
                <ValueRow label={t('bp.sel.total')} value={rupees(d.amountPaise)} strong testID="biz-sel-total" />
              </View>
              {d.payPageToken ? (
                <>
                  <Button label={t('bp.sel.pay', { amount: rupees(d.amountPaise) })} onPress={() => void pay(d)} testID={`biz-sel-pay-${d.id}`} />
                  <Text variant="muted" align="center">
                    {t('bp.sel.upiOrCard')}
                  </Text>
                </>
              ) : (
                <Text variant="muted" testID={`biz-sel-no-page-${d.id}`}>
                  {t('bp.sel.linkBySms')}
                </Text>
              )}
            </View>
          </Card>
        ))}

        {!starter && days !== null && replacements !== null && refundDays !== null ? (
          <Card testID="biz-sel-guarantee">
            <View style={kitStyles.gap}>
              <Text variant="bodyStrong">{t('bp.sel.comesWith')}</Text>
              {[t('bp.sel.g1', { days }), t('bp.sel.g2', { count: replacements }), t('bp.sel.g3', { days: refundDays })].map((line, i) => (
                <View key={i} style={kitStyles.row}>
                  <Icon name="check" size={18} color={colors.green} />
                  <Text style={styles.flex}>{line}</Text>
                </View>
              ))}
            </View>
          </Card>
        ) : null}
        <Button label={t('bp.sel.invoiceLater')} variant="secondary" onPress={() => router.push(routes.bizPayments)} testID="biz-sel-payments" />
      </View>
    );
  }
  return (
    <View style={styles.flex} testID="biz-selected">
      {header}
      <Screen onRefresh={() => void payments.refetch()} refreshing={payments.isRefetching}>
        {body}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });

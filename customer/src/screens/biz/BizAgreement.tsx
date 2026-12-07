import { Linking, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { v3bQueryKeys, type AgreementSummary } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Button, Card, EmptyState, ErrorState, LoadingState, Screen, Text } from '@/components';
import { useI18n } from '@/i18n';
import { formatDayIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { openSecureSheet } from '@/sheet/openSheet';
import { colors, fonts } from '@/theme';
import { kitStyles } from '../bp/kit';

type T = ReturnType<typeof useI18n>['t'];

/**
 * The 7-point "In short" of the signed agreement, from the numbers frozen with it. A point whose
 * numbers the server did not send is left out (never filled in by the app).
 */
export function agreementPoints(t: T, s: AgreementSummary): { key: string; text: string }[] {
  const out: { key: string; text: string }[] = [];
  if (s.firstHireFeePaise !== null) out.push({ key: 'firstHire', text: t('bp.agr.p1', { amount: rupees(s.firstHireFeePaise) }) });
  if (s.placementFeePercent !== null) out.push({ key: 'fee', text: t('bp.agr.p2', { percent: s.placementFeePercent }) });
  if (s.gstPercent !== null) out.push({ key: 'gst', text: s.gstPercent === 0 ? t('bp.agr.p3none') : t('bp.agr.p3', { percent: s.gstPercent }) });
  if (s.guaranteeDays !== null && s.freeReplacements !== null && s.replacementRefundDays !== null && s.placementFeePercent !== null) {
    out.push({ key: 'guarantee', text: t('bp.agr.p4', { days: s.guaranteeDays, percent: s.placementFeePercent, count: s.freeReplacements, refundDays: s.replacementRefundDays }) });
  }
  if (s.claimReportDays !== null) out.push({ key: 'claim', text: t('bp.agr.p5', { days: s.claimReportDays }) });
  out.push({ key: 'result', text: t('bp.agr.p6') });
  if (s.bypassMonths !== null && s.bypassPenaltyPercent !== null) out.push({ key: 'bypass', text: t('bp.agr.p7', { months: s.bypassMonths, percent: s.bypassPenaltyPercent }) });
  return out;
}

async function openCopy(url: string, download: boolean) {
  if (download) {
    await Linking.openURL(url).catch(() => undefined);
    return;
  }
  try {
    await openSecureSheet(url);
  } catch {
    await Linking.openURL(url).catch(() => undefined);
  }
}

/**
 * Redesign (7 Dec 2026), "My agreement": when and how it was signed, the "In short" from the
 * numbers frozen with it (GET /me/profiles/:pid/agreement) and the signed copy (hidden when the
 * server gives no link).
 */
export default function BizAgreement() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.kind === 'business' ? activeProfile.id : null;
  const query = useQuery({ queryKey: v3bQueryKeys.agreement(profileId ?? ''), queryFn: () => api.agreement(profileId!), enabled: Boolean(profileId) });
  const a = query.data;

  let body;
  if (!profileId) body = <EmptyState message={t('v3b.businessOnly')} />;
  else if (query.isLoading) body = <LoadingState />;
  else if (query.isError) body = <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  else if (!a || !a.signedAt) {
    body = (
      <Card testID="biz-agreement-unsigned">
        <View style={kitStyles.gap}>
          <Text>{t('bp.agr.notSigned')}</Text>
          <Button label={t('bizHome.signAgreement')} onPress={() => router.push(routes.verify('business_agreement', profileId))} testID="biz-agreement-sign" />
        </View>
      </Card>
    );
  } else {
    const points = agreementPoints(t, a.summary);
    body = (
      <View style={kitStyles.gap}>
        <Text variant="muted" testID="biz-agreement-signed">
          {[t('bp.agr.signed', { day: formatDayIst(a.signedAt) }), a.version ? t('bp.agr.version', { version: a.version }) : null].filter(Boolean).join(' · ')}
        </Text>
        <Card title={t('bp.agr.inShort')} testID="biz-agreement-points">
          <View style={kitStyles.gap}>
            {points.map((p, i) => (
              <View key={p.key} style={styles.point} testID={`biz-agreement-point-${p.key}`}>
                <View style={styles.num}>
                  <Text style={styles.numText}>{i + 1}</Text>
                </View>
                <Text style={kitStyles.flex}>{p.text}</Text>
              </View>
            ))}
          </View>
        </Card>
        {a.signedCopyUrl ? (
          <>
            <Button label={t('bp.agr.read')} variant="secondary" onPress={() => void openCopy(a.signedCopyUrl!, false)} testID="biz-agreement-read" />
            <Button label={t('bp.agr.download')} onPress={() => void openCopy(a.signedCopyUrl!, true)} testID="biz-agreement-download" />
          </>
        ) : null}
        <Text variant="muted">{t('bp.agr.frozen')}</Text>
      </View>
    );
  }
  return (
    <View style={styles.flex} testID="biz-agreement">
      <AppHeader title={t('bp.profile.agreement')} onBack={() => router.back()} showAccountActions />
      <Screen onRefresh={() => void query.refetch()} refreshing={query.isRefetching}>
        {body}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  point: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  num: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.blue100, alignItems: 'center', justifyContent: 'center' },
  numText: { fontFamily: fonts.body700, fontSize: 13, color: colors.blue },
});

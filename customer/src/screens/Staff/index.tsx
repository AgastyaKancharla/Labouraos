import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { v3bQueryKeys, type StaffMember } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { Button, Card, EmptyState, ErrorState, IconTile, LoadingState, ProgressBar, StatusChip, Text } from '@/components';
import { formatDateKey } from '@/components/form';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { colors } from '@/theme';
import { TabScreen } from '@/components/TabScreen';

function GuaranteeLine({ s }: { s: StaffMember }) {
  const { t } = useI18n();
  const g = s.guarantee;
  if (!g) return <Text variant="small" testID={`staff-guarantee-none-${s.placementId}`}>{t('staffTab.guaranteeOver')}</Text>;
  if (g.plan === 'starter') return <Text variant="small" testID={`staff-starter-${s.placementId}`}>{t('staffTab.starter')}</Text>;
  const day = Math.max(0, Math.min(g.day ?? 0, g.of));
  return (
    <View style={styles.gap6} testID={`staff-guarantee-${s.placementId}`}>
      <ProgressBar value={g.of > 0 ? day / g.of : 0} />
      <Text variant="small">
        {[
          g.day !== null ? t('staffTab.guaranteeDay', { day, of: g.of }) : null,
          g.replacementsLeft !== null ? t('staffTab.replacementsLeft', { count: g.replacementsLeft }) : null,
          g.endsOn ? t('staffTab.guaranteeEnds', { day: formatDateKey(g.endsOn) }) : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </Text>
    </View>
  );
}

/**
 * v3 (6 Dec 2026), business tab "My staff": everyone hired through Laboura — first name, trade,
 * joining day, salary and the 60-day guarantee as a bar with the free replacements left. "A worker
 * left" opens the existing report when the server allows it (the worker-left switch and its rules).
 */
export default function Staff() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.kind === 'business' ? activeProfile.id : null;
  const staff = useQuery({ queryKey: v3bQueryKeys.staff(profileId ?? ''), queryFn: () => api.staff(profileId!), enabled: Boolean(profileId) });
  const list = staff.data ?? [];
  const canReport = list.some((s) => s.canReportLeft);

  return (
    <TabScreen tab="staff" title={t('staffTab.title')} onRefresh={() => void staff.refetch()} refreshing={staff.isRefetching} testID="staff">
      {!profileId ? <EmptyState message={t('v3b.businessOnly')} /> : null}
      {profileId && staff.isLoading ? <LoadingState /> : null}
      {profileId && staff.isError ? <ErrorState error={staff.error} onRetry={() => void staff.refetch()} /> : null}
      {staff.data ? (
        <>
          <Card title={t('staffTab.title')} accent="good" testID="staff-list">
            <Text variant="muted">{t('staffTab.intro')}</Text>
            {list.length === 0 ? <EmptyState compact emoji="🧑‍🍳" message={t('staffTab.none')} /> : null}
            {list.map((s, i) => (
              <View key={s.placementId} style={[styles.item, i > 0 && styles.divider]} testID={`staff-row-${s.placementId}`}>
                <View style={styles.head}>
                  <IconTile icon="user" accent={s.guarantee?.plan === 'guarantee' ? 'good' : 'navy'} size={34} round />
                  <View style={styles.flex}>
                    <Text variant="bodyStrong">{`${s.firstName} · ${s.trade}`}</Text>
                    <Text variant="muted">
                      {[
                        s.vacancyCode,
                        s.joinedOn ? t('staffTab.joined', { day: formatDateKey(s.joinedOn) }) : t('staffTab.joining'),
                        s.salaryPaise ? t('staffTab.salary', { amount: rupees(s.salaryPaise) }) : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  {s.canReportLeft ? <StatusChip label={t('pipeline.joined')} tone="green" /> : null}
                </View>
                <GuaranteeLine s={s} />
              </View>
            ))}
          </Card>
          {canReport ? (
            <Card title={t('staffTab.workerLeft')} accent="orange" testID="staff-worker-left">
              <Text variant="muted">{t('staffTab.reportBody')}</Text>
              <Button label={t('staffTab.workerLeft')} variant="secondary" onPress={() => router.push(routes.workers)} testID="staff-worker-left-open" />
            </Card>
          ) : null}
          <Card title={t('teamTab.title')} accent="navy" testID="staff-team">
            <Text variant="muted">{t('teamTab.intro')}</Text>
            <Button label={t('teamTab.title')} variant="secondary" onPress={() => router.push(routes.team)} testID="staff-team-open" />
          </Card>
        </>
      ) : null}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap6: { gap: 6 },
  item: { paddingVertical: 12, gap: 8 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});

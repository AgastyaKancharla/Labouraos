import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { VacancyStatus } from '@/api/types';
import { v3bQueryKeys, type HiringVacancy } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { Button, Card, EmptyState, ErrorState, IconTile, ListRow, LoadingState, StatGrid, StatTile, StatusChip, Text } from '@/components';
import { formatDateKey } from '@/components/form';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { v3bRoutes } from '@/navigation/v3bRoutes';
import type { Tone } from '@/theme';
import { V3bTabShell } from '../v3bShell';

export const VACANCY_TONE: Record<VacancyStatus, Tone> = {
  draft: 'neutral',
  awaiting_otp: 'amber',
  waiting_for_visit: 'cyan',
  open: 'green',
  filled: 'blue',
  closed: 'neutral',
  being_checked: 'amber',
};

type T = ReturnType<typeof useI18n>['t'];

/** "₹18,000–₹22,000 a month". */
export function salaryLine(t: T, v: { salaryMinPaise: number | null; salaryMaxPaise: number | null; salaryPeriod: 'monthly' | 'daily' }): string | null {
  if (!v.salaryMinPaise) return null;
  if (!v.salaryMaxPaise || v.salaryMaxPaise === v.salaryMinPaise) return t('hiringTab.salaryFrom', { min: rupees(v.salaryMinPaise) });
  return t(v.salaryPeriod === 'daily' ? 'hiringTab.salaryDaily' : 'hiringTab.salary', { min: rupees(v.salaryMinPaise), max: rupees(v.salaryMaxPaise) });
}

function VacancyRow({ v, last }: { v: HiringVacancy; last: boolean }) {
  const { t } = useI18n();
  return (
    <ListRow
      leading={<IconTile icon="briefcase" accent={v.status === 'open' ? 'good' : v.status === 'closed' ? 'navy' : 'gold'} size={34} round />}
      title={`${v.trade}${v.role ? ` · ${v.role}` : ''} · ${t('hiringTab.filled', { filled: v.filled, openings: v.openings })}`}
      subtitle={[
        v.code,
        salaryLine(t, v),
        v.startDate ? t('hiringTab.startOn', { day: formatDateKey(v.startDate) }) : null,
        t('hiringTab.counts', { shown: v.counts.shown, interviews: v.counts.interviews, joined: v.counts.joined }),
      ]
        .filter(Boolean)
        .join(' · ')}
      trailing={<StatusChip label={t(`vacancyStatus.${v.status}`)} tone={VACANCY_TONE[v.status]} />}
      onPress={() => router.push(v3bRoutes.vacancyView(v.id))}
      last={last}
      testID={`hiring-row-${v.code ?? v.id}`}
    />
  );
}

/**
 * v3 (6 Dec 2026), business tab "Hiring": every vacancy with how far it got (shown, interviews,
 * joined); a tap opens the vacancy's own page. Open ones first, then the rest.
 */
export default function Hiring() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.kind === 'business' ? activeProfile.id : null;
  const hiring = useQuery({ queryKey: v3bQueryKeys.hiring(profileId ?? ''), queryFn: () => api.hiring(profileId!), enabled: Boolean(profileId) });
  const data = hiring.data;
  const active = (data?.vacancies ?? []).filter((v) => v.status !== 'closed' && v.status !== 'filled');
  const done = (data?.vacancies ?? []).filter((v) => v.status === 'closed' || v.status === 'filled');

  return (
    <V3bTabShell tab="hiring" title={t('hiringTab.title')} onRefresh={() => void hiring.refetch()} refreshing={hiring.isRefetching} testID="hiring">
      {!profileId ? <EmptyState message={t('v3b.businessOnly')} /> : null}
      {profileId && hiring.isLoading ? <LoadingState /> : null}
      {profileId && hiring.isError ? <ErrorState error={hiring.error} onRetry={() => void hiring.refetch()} /> : null}
      {data ? (
        <>
          <StatGrid>
            <StatTile label={t('hiringTab.open')} value={active.length} accent="good" icon="briefcase" testID="hiring-stat-open" />
            <StatTile label={t('hiringTab.today')} value={data.interviewsToday} accent="cyan" icon="calendar" testID="hiring-stat-today" />
            <StatTile label={t('hiringTab.underGuarantee')} value={data.staffUnderGuarantee} accent="gold" icon="shield" testID="hiring-stat-guarantee" />
          </StatGrid>
          <Card title={t('hiringTab.title')} accent="royal" testID="hiring-list">
            <Text variant="muted">{t('hiringTab.intro')}</Text>
            {data.vacancies.length === 0 ? <EmptyState compact emoji="📋" message={t('hiringTab.none')} /> : null}
            {[...active, ...done].map((v, i, all) => (
              <VacancyRow key={v.id} v={v} last={i === all.length - 1} />
            ))}
            <View style={styles.add}>
              <Button label={t('hiringTab.add')} variant="secondary" onPress={() => router.push(routes.addVacancy)} testID="hiring-add" />
            </View>
          </Card>
        </>
      ) : null}
    </V3bTabShell>
  );
}

const styles = StyleSheet.create({ add: { marginTop: 8 } });

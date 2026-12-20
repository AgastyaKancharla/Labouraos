import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useEndpoints } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { Card, IconTile, ListRow } from '@/components';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';

/**
 * Owner, 20 Dec 2026: the Today tab says how many of the agent's own ready jobs have people who fit, and opens
 * Today's matches (FA28). Hidden while it loads or when it fails, so Today never breaks because of it.
 */
export function TodaysMatchesCard({ enabled }: { enabled: boolean }) {
  const { t } = useI18n();
  const { selling } = useEndpoints();
  const q = useQuery({ queryKey: queryKeys.todayMatches(), queryFn: () => selling.todayMatches(), enabled, refetchInterval: 60_000 });
  if (!q.data) return null;
  const s = q.data.summary;
  return (
    <Card title={t('tm.cardTitle')} icon="users" accent="green" testID="todays-matches-card">
      <ListRow
        leading={<IconTile icon="users" accent="green" size={34} />}
        title={s.jobs > 0 ? t('tm.cardSub', { jobs: s.jobs, people: s.people }) : t('tm.cardNone')}
        subtitle={s.jobs > 0 ? `${s.paid} ${t('tm.paid').toLowerCase()} · ${s.notPaid} ${t('tm.notPaid').toLowerCase()}` : undefined}
        onPress={s.jobs > 0 ? () => router.push(routes.todaysMatches) : undefined}
        last
        testID="todays-matches-open"
      />
    </Card>
  );
}

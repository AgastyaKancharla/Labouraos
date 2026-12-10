import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useEndpoints } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { MyReviewRow } from '@/api/endpoints';
import { Card, EmptyState, ErrorState, Icon, ListRow, LoadingState, Screen, StatusChip, Text } from '@/components';
import { useI18n } from '@/i18n';
import { formatStampIst } from '@/lib/format';
import { pageRoutes } from '@/navigation/routes';
import { AppHeader } from '../_shared/AppHeader';

/**
 * FA27 — My call reviews (audit feedback to agents, 9 Dec 2026): the audits of the field agent's own calls, newest
 * first, with the Monday / monthly sentence on top. Read only: the score and who reviewed it. Data: GET /me/quality.
 * Asking for a review and the chat are on the web console.
 */
export default function MyReviewsScreen() {
  const { t } = useI18n();
  const { myQuality } = useEndpoints();
  const q = useQuery({ queryKey: queryKeys.myReviews, queryFn: () => myQuality.list() });

  const subtitle = (r: MyReviewRow) => [r.callAt ? formatStampIst(r.callAt) : r.callCode, r.with, r.auditLabel, r.by?.name].filter(Boolean).join(' · ');

  return (
    <View style={styles.flex} testID="screen-FA27">
      <AppHeader title={t('fa27.title')} />
      <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
        {q.isPending ? (
          <LoadingState />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <>
            <Text variant="muted">{t('fa27.intro')}</Text>
            {q.data.summary.lastWeek.count > 0 || q.data.summary.lastMonth.count > 0 ? (
              <Card testID="fa27-summary">
                {q.data.summary.lastWeek.count > 0 ? <Text>{q.data.summary.lastWeek.text}</Text> : null}
                {q.data.summary.lastMonth.count > 0 ? <Text>{q.data.summary.lastMonth.text}</Text> : null}
              </Card>
            ) : null}
            <Card testID="fa27-list">
              {q.data.audits.length === 0 ? <EmptyState compact emoji="🎧" message={t('fa27.none')} /> : null}
              {q.data.audits.map((r, i) => (
                <ListRow
                  key={r.id}
                  title={r.criticalFail ? t('fa27.fail') : `${r.score} / 100`}
                  subtitle={subtitle(r)}
                  trailing={
                    <View style={styles.side}>
                      {r.status === 'new' ? <StatusChip label={t('fa27.new')} tone="amber" /> : null}
                      <Icon name="chevron-right" size={16} />
                    </View>
                  }
                  onPress={() => router.push(pageRoutes.myReview(r.id) as never)}
                  last={i === q.data.audits.length - 1}
                  testID={`fa27-row-${r.id}`}
                />
              ))}
            </Card>
          </>
        )}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  side: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});

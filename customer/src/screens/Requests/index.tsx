import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { CallbackRequestItem } from '@/api/types';
import { AppHeader, Button, Card, EmptyState, ErrorState, ListRow, LoadingState, Screen, StatusChip } from '@/components';
import { formatClock } from '@/components/form';
import { useI18n, type MessageKey } from '@/i18n';
import { formatDayIst, formatTimeIst } from '@/lib/format';
import { routes } from '@/navigation/routes';

const STATUS: Record<CallbackRequestItem['status'], { label: MessageKey; tone: 'amber' | 'cyan' | 'green' | 'neutral' }> = {
  open: { label: 'requests.status.open', tone: 'amber' },
  assigned: { label: 'requests.status.assigned', tone: 'cyan' },
  done: { label: 'requests.status.done', tone: 'green' },
  cancelled: { label: 'requests.status.cancelled', tone: 'neutral' },
};

/**
 * App v3 (6 Dec 2026): My requests — every "Call me back" (and "Ask us to
 * change") I sent, newest first, with its status: waiting, an agent has it,
 * done. People stop asking twice when they can see the first one.
 */
export default function Requests() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const query = useQuery({ queryKey: queryKeys.callbackRequests, queryFn: () => api.callbackRequests() });
  const items = query.data ?? [];
  return (
    <View style={styles.flex} testID="requests">
      <AppHeader title={t('requests.title')} onBack={() => router.back()} showAccountActions />
      <Screen onRefresh={() => void query.refetch()} refreshing={query.isRefetching}>
        {query.isLoading ? <LoadingState /> : null}
        {query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
        {query.data ? (
          <Card testID="requests-list">
            {items.length === 0 ? (
              <EmptyState compact emoji="📞" message={t('requests.none')} />
            ) : (
              items.map((r, i) => (
                <ListRow
                  key={r.id}
                  title={t(`topic.${r.topic}`)}
                  subtitle={[
                    t('requests.sentOn', { day: formatDayIst(r.createdAt), time: formatTimeIst(r.createdAt) }),
                    r.preferredFrom && r.preferredTo ? t('requests.window', { from: formatClock(r.preferredFrom), to: formatClock(r.preferredTo) }) : null,
                    r.doneAt ? t('requests.doneOn', { day: formatDayIst(r.doneAt) }) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  trailing={<StatusChip label={t(STATUS[r.status].label)} tone={STATUS[r.status].tone} />}
                  last={i === items.length - 1}
                  testID={`requests-${r.id}`}
                />
              ))
            )}
          </Card>
        ) : null}
        <Button label={t('help.callMeBack')} onPress={() => router.push(routes.help)} testID="requests-new" />
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });

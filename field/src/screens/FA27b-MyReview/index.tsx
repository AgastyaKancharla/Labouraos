import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEndpoints } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { isApiError } from '@/api/errors';
import { Banner, Button, Card, ErrorState, LoadingState, Screen, Text } from '@/components';
import { useI18n } from '@/i18n';
import { formatStampIst } from '@/lib/format';
import { AppHeader } from '../_shared/AppHeader';

/**
 * FA27b — One review of my call (read only): the score, who reviewed it, what went well and what to do differently, the
 * failed critical items, "I have read this" after a critical fail, and the recording of his own call once it is audited.
 * Data: GET /me/quality/:id (own audits only; another person's is 404), POST /me/quality/:id/acknowledge, GET /calls/:id/recording.
 */
export default function MyReviewScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { myQuality } = useEndpoints();
  const client = useQueryClient();
  const q = useQuery({ queryKey: queryKeys.myReview(id ?? ''), queryFn: () => myQuality.one(id as string), enabled: Boolean(id) });
  const [problem, setProblem] = useState<string | null>(null);
  const ack = useMutation({
    mutationFn: () => myQuality.acknowledge(id as string),
    onSuccess: () => void client.invalidateQueries({ queryKey: queryKeys.myReviews }),
    onError: (e) => setProblem(isApiError(e) ? e.message : t('fa27b.listenError')),
  });
  const listen = useMutation({
    mutationFn: async () => {
      const { url } = await myQuality.recording(q.data?.audit.callId as string);
      await Linking.openURL(url);
    },
    onError: () => setProblem(t('fa27b.listenError')),
  });

  const a = q.data?.audit;
  return (
    <View style={styles.flex} testID="screen-FA27b">
      <AppHeader title={t('fa27b.title')} />
      <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
        {q.isPending ? (
          <LoadingState />
        ) : q.isError || !a ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <>
            <Card testID="fa27b-score">
              <Text variant="h1">{a.criticalFail ? t('fa27.fail') : `${a.score} / 100`}</Text>
              <Text variant="muted">{[q.data.call.at ? formatStampIst(q.data.call.at) : q.data.call.code, q.data.call.with].filter(Boolean).join(' · ')}</Text>
              <Text variant="muted">{`${t('fa27b.by')}: ${[a.by?.name, a.auditLabel].filter(Boolean).join(' · ')}`}</Text>
            </Card>
            {a.criticalFails.length > 0 ? (
              <Card testID="fa27b-failed">
                <Text variant="label">{t('fa27b.failed')}</Text>
                {a.criticalFails.map((c) => (
                  <Text key={c.key}>{c.note ? `${c.label}: ${c.note}` : c.label}</Text>
                ))}
              </Card>
            ) : null}
            {a.whatWentWell ? (
              <Card testID="fa27b-well">
                <Text variant="label">{t('fa27b.wentWell')}</Text>
                <Text>{a.whatWentWell}</Text>
              </Card>
            ) : null}
            {a.whatToDoDifferently ? (
              <Card testID="fa27b-different">
                <Text variant="label">{t('fa27b.different')}</Text>
                <Text>{a.whatToDoDifferently}</Text>
              </Card>
            ) : null}
            {a.needsAcknowledge && !ack.isSuccess ? <Button label={t('fa27b.ack')} loading={ack.isPending} onPress={() => ack.mutate()} testID="fa27b-ack" /> : null}
            {ack.isSuccess ? <Banner tone="ok" message={t('fa27b.acked')} /> : null}
            {q.data.call.canPlay ? (
              <Button label={t('fa27b.listen')} variant="secondary" loading={listen.isPending} onPress={() => listen.mutate()} testID="fa27b-listen" />
            ) : q.data.call.hasRecording ? null : (
              <Text variant="muted">{t('fa27b.noRecording')}</Text>
            )}
            {problem ? <Banner tone="error" message={problem} /> : null}
            <Text variant="muted">{t('fa27b.webNote')}</Text>
          </>
        )}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});

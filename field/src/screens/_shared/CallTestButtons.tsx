import { StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Text } from '@/components';
import { useEndpoints } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { useI18n } from '@/i18n';
import { colors, radius, space } from '@/theme';
import { ErrorBanner } from '../_selling';

/** How often the buttons look again while the call is open. */
const POLL_MS = 3_000;

/**
 * Test server only (29 Nov, browser test): no real call is placed there, so
 * nothing reports "answered" and every step that needs an answered call (the
 * in-shop candidate call, follow-ups, joining, worker left) could not be
 * tested. Under a placed call these buttons tell the server what the phone
 * system would report. They show only when GET /calls/:id says `testMode`,
 * so they never appear on the live system (the server refuses there too).
 */
export function CallTestButtons({ callId, onChanged, testID = 'call-test' }: { callId: string | null | undefined; onChanged?: () => void; testID?: string }) {
  const { t } = useI18n();
  const { selling } = useEndpoints();
  const client = useQueryClient();
  const call = useQuery({
    queryKey: queryKeys.call(callId ?? ''),
    queryFn: () => selling.call(callId!),
    enabled: !!callId,
    // Stop once the call has ended, or at once on the live system (review on #212).
    refetchInterval: (q) => (q.state.data && (!q.state.data.testMode || q.state.data.endedAt) ? false : POLL_MS),
  });
  const pretend = useMutation({
    mutationFn: (outcome: 'answered' | 'no_answer' | 'ended') => selling.callTestMode(callId!, outcome),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: queryKeys.call(callId!) });
      onChanged?.();
    },
  });
  const c = call.data;
  if (!callId || !c?.testMode || c.endedAt) return null;
  return (
    <View style={styles.box} testID={testID}>
      <Text variant="bodyStrong">{t('calltest.title')}</Text>
      <Text variant="muted">{t('calltest.body')}</Text>
      <View style={styles.row}>
        {c.answered ? (
          <Button label={t('calltest.ended')} variant="secondary" loading={pretend.isPending} onPress={() => pretend.mutate('ended')} style={styles.flex1} testID={`${testID}-ended`} />
        ) : (
          <>
            <Button label={t('calltest.answered')} variant="secondary" loading={pretend.isPending} onPress={() => pretend.mutate('answered')} style={styles.flex1} testID={`${testID}-answered`} />
            <Button label={t('calltest.noAnswer')} variant="secondary" loading={pretend.isPending} onPress={() => pretend.mutate('no_answer')} style={styles.flex1} testID={`${testID}-no-answer`} />
          </>
        )}
      </View>
      <ErrorBanner error={pretend.error} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.gold, borderRadius: radius.md, padding: space.md, gap: space.xs },
  row: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  flex1: { flex: 1 },
});

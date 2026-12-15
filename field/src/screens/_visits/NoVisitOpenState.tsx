import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Button, EmptyState } from '@/components';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';

/**
 * Shown on a /visit/* step (talk, proof, outcome, agreement, vacancies, done,
 * verify) opened with no visit open for this agent — a stale tab, a shared
 * link, or the back button landing here after the visit already closed. A
 * plain sentence and a way back, instead of the generic "Something went
 * wrong" the step showed before (field QA pass, 14 Dec 2026).
 */
export function NoVisitOpenState() {
  const { t } = useI18n();
  return (
    <View style={styles.wrap} testID="no-visit-open">
      <EmptyState message={t('common.noVisitOpen')} emoji="🧭" />
      <Button label={t('common.backToToday')} onPress={() => router.replace(routes.home)} testID="no-visit-open-today" />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 16, paddingHorizontal: 16, paddingTop: 8 },
});

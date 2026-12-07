import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Card, Text } from '@/components';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';

/**
 * PLACEHOLDER (redesign, 7 Dec 2026): the job seeker agent owns the real "Talk to Laboura" card
 * (branch redesign/app-jobseeker); this minimal one keeps the same API and is replaced at merge.
 */
export function TalkToLaboura({ code }: { code: string }) {
  const { t } = useI18n();
  return (
    <Card testID="talk-to-laboura">
      <View style={styles.gap}>
        <Text variant="bodyStrong">{t('bp.talk.title')}</Text>
        {code ? <Text variant="muted" testID="talk-to-laboura-code">{t('bp.talk.code', { code })}</Text> : null}
        <Button label={t('bp.talk.help')} variant="secondary" onPress={() => router.push(routes.help)} testID="talk-to-laboura-help" />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({ gap: { gap: 8 } });

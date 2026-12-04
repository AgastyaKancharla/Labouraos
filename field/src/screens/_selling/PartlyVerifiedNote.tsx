import { StyleSheet, View } from 'react-native';
import type { PartlyVerified } from '@/api/endpoints';
import { Banner, Text } from '@/components';
import { useI18n } from '@/i18n';

/**
 * "Aadhaar partly verified · waiting for Team Lead" (design of 4 Dec 2026, §3): his Aadhaar is
 * genuine (UIDAI's signature, 18 or over) but its name is written differently from the registered
 * name. The server sends the words — why, with both names, the likely cause and what to tell him —
 * only to staff who may already see him; this only shows them.
 */
export function PartlyVerifiedNote({ info }: { info: PartlyVerified | null | undefined }) {
  const { t } = useI18n();
  if (!info) return null;
  return (
    <View style={styles.gap} testID="partly-verified">
      <Banner tone="warn" title={info.status} message={info.reason} testID="partly-verified-status" />
      <Text variant="muted" testID="partly-verified-hint">{t('fa10b.partly.cause', { hint: info.hint })}</Text>
      {info.anotherIdRequested ? <Text variant="muted" testID="partly-verified-another-id">{t('fa10b.partly.anotherId')}</Text> : null}
      <Text testID="partly-verified-tell">{t('fa10b.partly.tell', { text: info.tellHim })}</Text>
    </View>
  );
}

const styles = StyleSheet.create({ gap: { gap: 6 } });

import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { Banner, Button, Card, Text } from '@/components';
import { useI18n } from '@/i18n';
import { formatDayIst } from '@/lib/format';
import { openSecureSheet } from '@/sheet/openSheet';

/**
 * Item 12 (3 Dec 2026): "My signed documents". The job seeker's terms, the partner's terms or the
 * business agreement the person agreed to by code, each opening a printable copy of the exact text
 * ("Print or save as PDF") from a signed link the server makes fresh each time.
 */
export function SignedCopies({ profileId }: { profileId: string }) {
  const { t } = useI18n();
  const api = useCustomerApi();
  const copies = useQuery({ queryKey: ['signed-copies', profileId], queryFn: () => api.signedCopies(profileId), staleTime: 60_000 });
  const [failed, setFailed] = useState(false);
  const list = (copies.data ?? []).filter((c) => c.copyUrl);
  if (!list.length) return null;
  return (
    <Card title={t('privacy.signedTitle')} accent="navy" emoji="📄" testID="privacy-signed">
      <View style={styles.gap}>
        <Text variant="muted">{t('privacy.signedBody')}</Text>
        {list.map((copy) => (
          <Button
            key={copy.kind}
            variant="secondary"
            label={copy.signedAt ? t('privacy.signedOpenOn', { title: copy.title, date: formatDayIst(copy.signedAt) }) : copy.title}
            onPress={() => {
              setFailed(false);
              void openSecureSheet(copy.copyUrl!).catch(() => setFailed(true));
            }}
            testID={`privacy-signed-${copy.kind}`}
          />
        ))}
        {failed ? <Banner tone="error" message={t('sheet.failed')} /> : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({ gap: { gap: 10 } });

import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/auth/AuthProvider';
import { useCustomerApi } from '@/api/ApiProvider';
import { AppHeader, Banner, Button, Card, Screen, Text } from '@/components';
import { openSecureSheet } from '@/sheet/openSheet';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';

/** The public privacy policy page (proposal 8.3: on laboura.com). Overridable per build. */
export const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL || 'https://laboura.com/privacy';

/**
 * Privacy (proposal 7.1, 7.4): what the app collects and why, the grievance
 * contact (from the server), the privacy policy, and "Delete my account" —
 * required inside the app by both stores.
 */
export default function Privacy() {
  const { t } = useI18n();
  const { account } = useAuth();
  return (
    <View style={styles.flex} testID="privacy">
      <AppHeader title={t('privacy.title')} onBack={() => router.back()} showAccountActions />
      <Screen>
        <Card title={t('privacy.whatTitle')} accent="good" emoji="🔒">
          <View style={styles.gap}>
            <Text>{t('privacy.what')}</Text>
            <Text>{t('privacy.never')}</Text>
            <Text>{t('privacy.consents')}</Text>
          </View>
        </Card>
        <Card title={t('privacy.grievanceTitle')} accent="gold" emoji="📮">
          <Text testID="privacy-grievance">{account?.grievanceContact || t('privacy.grievanceFallback')}</Text>
        </Card>
        <SignedCopyCard />
        <Button label={t('privacy.policy')} variant="secondary" onPress={() => void Linking.openURL(PRIVACY_URL)} testID="privacy-policy" />
        <Button label={t('privacy.delete')} variant="danger" onPress={() => router.push(routes.deleteAccount)} testID="privacy-delete" />
      </Screen>
    </View>
  );
}

/**
 * 3 Dec 2026 (deep check item 12): the person's own signed copy — a job seeker's or partner's
 * accepted terms, or the owner's signed agreement — opened in the secure sheet, where
 * "Save as PDF" keeps it. Not shown before a profile is chosen.
 */
function SignedCopyCard() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { activeProfile } = useAuth();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  if (!activeProfile) return null;
  const open = async () => {
    setBusy(true);
    setProblem(false);
    try {
      const link = await api.signedCopyLink(activeProfile.id);
      await openSecureSheet(link.url);
    } catch {
      setProblem(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={t('privacy.copyTitle')} accent="royal" emoji="📄">
      <View style={styles.gap}>
        <Text>{t('privacy.copyBody')}</Text>
        {problem ? <Banner tone="warn" message={t('privacy.copyProblem')} testID="privacy-copy-problem" /> : null}
        <Button label={t('privacy.copyButton')} variant="secondary" onPress={() => void open()} loading={busy} testID="privacy-copy" />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 }, gap: { gap: 10 } });

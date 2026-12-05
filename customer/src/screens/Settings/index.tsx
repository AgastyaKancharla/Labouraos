import { StyleSheet, View } from 'react-native';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { apiMode } from '@/api/config';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Button, Card, Screen, Text } from '@/components';
import { LANGUAGES, useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';

/**
 * Settings: the app language (1 Dec), app version, sign out.
 * Notification switches arrive with the notifications work (Agent C).
 */
export default function Settings() {
  const { t, language } = useI18n();
  const current = LANGUAGES.find((l) => l.code === language);
  const { signOut, status, activeProfile } = useAuth();
  // 3 Dec 2026: a job seeker or a business owner adds where Laboura sends their money (partners: in their own steps).
  const canAddPayout = activeProfile?.kind === 'job_seeker' || (activeProfile?.kind === 'business' && (activeProfile.businessRole ?? 'owner') === 'owner' && !activeProfile.branchName);
  return (
    <View style={styles.flex} testID="settings">
      <AppHeader title={t('settings.title')} onBack={() => router.back()} showAccountActions={status === 'signed_in'} />
      <Screen>
        <Card title={t('settings.language')} accent="royal" emoji="🌐">
          <Text testID="settings-language">{current ? `${current.name}${current.code === 'en' ? '' : ` (${current.english})`}` : ''}</Text>
          <Button label={t('settings.changeLanguage')} variant="secondary" onPress={() => router.push(routes.changeLanguage)} testID="settings-change-language" />
        </Card>
        {status === 'signed_in' && canAddPayout ? (
          <Card title={t('payout.menu')} accent="gold" emoji="💸" testID="settings-payout">
            <Text variant="muted">{t('payout.menuBody')}</Text>
            <Button label={t('payout.open')} variant="secondary" onPress={() => router.push(routes.payout)} testID="settings-payout-open" />
          </Card>
        ) : null}
        <Card title={t('settings.about')} accent="navy" emoji="ℹ️">
          <Text testID="settings-version">{t('settings.version', { version: Constants.expoConfig?.version ?? '—' })}</Text>
          {apiMode() === 'mock' ? <Text variant="muted">{t('settings.mockMode')}</Text> : null}
        </Card>
        {status === 'signed_in' ? (
          <Button label={t('menu.signOut')} variant="danger" onPress={() => void signOut().then(() => router.replace(routes.welcome))} testID="settings-sign-out" />
        ) : null}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });

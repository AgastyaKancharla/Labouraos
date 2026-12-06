import { StyleSheet, Switch, View } from 'react-native';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { apiMode } from '@/api/config';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Button, Card, Screen, Text } from '@/components';
import { LANGUAGES, useI18n } from '@/i18n';
import { useReadAloudSetting } from '@/lib/readAloud';
import { routes } from '@/navigation/routes';
import { NotificationSettingsCard } from '@/push';

/**
 * Settings (Me → Settings): the app language, notifications (moved here from
 * Messages, with the server's own quiet hours and daily limit), read-aloud on
 * or off, and the app version. App v3 (6 Dec 2026): my details, mobile,
 * payout details and Sign out live on Me, so they are not repeated here.
 */
export default function Settings() {
  const { t, language } = useI18n();
  const current = LANGUAGES.find((l) => l.code === language);
  const { status } = useAuth();
  const [readAloud, setReadAloud] = useReadAloudSetting();
  return (
    <View style={styles.flex} testID="settings">
      <AppHeader title={t('settings.title')} onBack={() => router.back()} showAccountActions={status === 'signed_in'} />
      <Screen>
        <Card title={t('settings.language')} accent="royal" emoji="🌐">
          <Text testID="settings-language">{current ? `${current.name}${current.code === 'en' ? '' : ` (${current.english})`}` : ''}</Text>
          <Button label={t('settings.changeLanguage')} variant="secondary" onPress={() => router.push(routes.changeLanguage)} testID="settings-change-language" />
        </Card>
        {status === 'signed_in' ? <NotificationSettingsCard /> : null}
        <Card title={t('readAloud.title')} accent="gold" emoji="🔊" testID="settings-read-aloud">
          <View style={styles.row}>
            <Text style={styles.flex}>{t('readAloud.body')}</Text>
            <Switch value={readAloud} onValueChange={setReadAloud} accessibilityLabel={t('readAloud.title')} testID="settings-read-aloud-switch" />
          </View>
        </Card>
        <Card title={t('settings.about')} accent="navy" emoji="ℹ️">
          <Text testID="settings-version">{t('settings.version', { version: Constants.expoConfig?.version ?? '—' })}</Text>
          {apiMode() === 'mock' ? <Text variant="muted">{t('settings.mockMode')}</Text> : null}
        </Card>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 }, row: { flexDirection: 'row', alignItems: 'center', gap: 12 } });

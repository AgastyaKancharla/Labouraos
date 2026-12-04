import { useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, StyleSheet, View, type TextInputInstance } from 'react-native';
import { router } from 'expo-router';
import { Banner, Button, Card, Screen, Text, TextField, TopBar } from '@/components';
import { useAuth } from '@/auth/AuthProvider';
import { shortDeviceId } from '@/auth/device';
import { isApiError } from '@/api/errors';
import { useI18n, type MessageKey } from '@/i18n';
import { routes } from '@/navigation/routes';
import { colors, radius } from '@/theme';
import { loginErrorKey, refusalParams, sessionReasonKey } from './messages';

const logo = require('../../../assets/logo-mark.png');

/**
 * FA01 — Field agent sign in. Staff code + password on the approved phone,
 * then FA02 for the code read out by the Team Lead. The temporary password
 * (first login) opens FA01b "Set your password"; "Forgot password?" opens
 * FA01c (a reset code from a senior). Laboura Field is for field
 * agents only (owner decision 14 Nov): the server refuses every other role
 * ("This app is for field agents. Please sign in at <the office address>.",
 * the address from the server's PUBLIC_APP_URL) before
 * any device or code request is made. The CEO no longer uses Laboura Field;
 * the owners use their own field agent account.
 */
export default function LoginScreen() {
  const { t } = useI18n();
  const { startLogin, signOutReason, deviceId } = useAuth();
  const [staffCode, setStaffCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  const [serverMessage, setServerMessage] = useState<string | null>(null);
  const [errorParams, setErrorParams] = useState<{ address: string } | undefined>(undefined);
  const passwordRef = useRef<TextInputInstance>(null);

  async function submit() {
    setErrorKey(null);
    setServerMessage(null);
    if (!staffCode.trim() || !password) {
      setErrorKey('fa01.missingFields');
      return;
    }
    setBusy(true);
    try {
      const result = await startLogin(staffCode, password);
      if (result.kind === 'awaiting_code') router.push(routes.loginCode);
      // First login: the temporary password was recognised (Master Guide rev 174–175).
      else if (result.kind === 'setup_required') router.push(routes.setup);
      else router.replace(routes.home);
    } catch (error) {
      const message = isApiError(error) ? error.message : '';
      const key = loginErrorKey(error);
      setErrorKey(key);
      setErrorParams(refusalParams(error));
      if (key === 'common.error') setServerMessage(message || null);
    } finally {
      setBusy(false);
    }
  }

  const reasonKey = signOutReason ? sessionReasonKey(signOutReason) : null;

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <TopBar title={t('common.brand')} subtitle={t('common.fieldAgent')} />
      <Screen testID="screen-FA01">
        <View style={styles.form}>
          <View style={styles.titleRow}>
            <Image source={logo} style={styles.logo} accessibilityIgnoresInvertColors />
            <Text variant="h1" accessibilityRole="header" style={styles.title}>
              {t('fa01.title')}
            </Text>
          </View>
          {reasonKey && !errorKey ? <Banner tone="info" message={t(reasonKey)} testID="session-ended" /> : null}
          <Card stripe accent="royal" style={styles.card}>
            <TextField
              label={t('fa01.staffCode')}
              value={staffCode}
              onChangeText={setStaffCode}
              placeholder={t('fa01.staffCodePlaceholder')}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="username"
              textContentType="username"
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
              testID="staff-code"
            />
            <TextField
              ref={passwordRef}
              label={t('fa01.password')}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={() => void submit()}
              testID="password"
            />
            {errorKey ? (
              <Banner
                tone="error"
                message={
                  errorKey === 'fa01.devicePending'
                    ? t(errorKey, { device: deviceId ? shortDeviceId(deviceId) : '' })
                    : (serverMessage ?? t(errorKey, errorParams))
                }
                testID="login-error"
              />
            ) : null}
            <Button
              label={busy ? t('fa01.signingIn') : t('fa01.signIn')}
              onPress={() => void submit()}
              loading={busy}
              fullWidth
              testID="sign-in"
            />
          </Card>
          <Button label={t('access.forgot.link')} variant="secondary" onPress={() => router.push(routes.forgotPassword)} testID="forgot-password" />
          <Text variant="muted">{t('fa01.approvedPhoneNote')}</Text>
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  form: { gap: 16, paddingTop: 24 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 40, height: 40, borderRadius: radius.md },
  title: { flexShrink: 1 },
  card: { gap: 16 },
});

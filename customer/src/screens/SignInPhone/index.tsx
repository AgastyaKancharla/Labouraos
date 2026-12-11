import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useCustomerApi } from '@/api/ApiProvider';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Card, LoadingState, Screen, Text } from '@/components';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';
import { PhoneOtpForm } from '../shared/PhoneOtpForm';
import { PinSignInForm } from '../shared/PinSignInForm';
import { useSignInMode } from '../shared/useSignInMode';

/**
 * "Continue with mobile number". Mode "otp": the number is verified with a
 * WhatsApp code. Mode "pin" (GET /config signInMode, owner 10 Dec 2026): the
 * number and a 4-digit PIN, no code, until WhatsApp codes are approved.
 */
export default function SignInPhone() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { completeSignIn } = useAuth();
  const mode = useSignInMode();
  const done = async (result: Parameters<typeof completeSignIn>[0]) => {
    await completeSignIn(result);
    router.replace(routes.start);
  };
  return (
    <View style={styles.flex} testID="sign-in-phone">
      <AppHeader title={t('signIn.mobileTitle')} onBack={() => router.back()} />
      <Screen>
        <Card accent="royal">
          <View style={styles.gap}>
            {mode === null ? <LoadingState compact /> : null}
            {mode === 'pin' ? (
              <>
                <Text variant="muted">{t('pin.why')}</Text>
                <PinSignInForm onSignedIn={done} />
              </>
            ) : null}
            {mode === 'otp' ? (
              <>
                <Text variant="muted">{t('signIn.mobileWhy')}</Text>
                <PhoneOtpForm
                  send={(phone, _consent, resendOf) => api.sendSignInOtp(phone, resendOf)}
                  verify={async (input) => done(await api.verifySignInOtp(input))}
                />
              </>
            ) : null}
          </View>
        </Card>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 }, gap: { gap: 12 } });

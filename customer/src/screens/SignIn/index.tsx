import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useCustomerApi } from '@/api/ApiProvider';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Card, LoadingState, Screen, Text } from '@/components';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';
import { PhoneOtpForm } from '../shared/PhoneOtpForm';
import { PinSignInForm } from '../shared/PinSignInForm';
import { useSignInMode } from '../shared/useSignInMode';

/**
 * Sign-in (owner, 24 Nov): the mobile number is the only way in — no Google
 * or Apple button. The number is checked by OTP on this screen and the
 * account starts. With signInMode "pin" (GET /config; owner, 10 Dec 2026,
 * until WhatsApp codes are approved) it is the number and a 4-digit PIN.
 */
export default function SignIn() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { completeSignIn, signedOutReason } = useAuth();
  const mode = useSignInMode();
  const done = async (result: Parameters<typeof completeSignIn>[0]) => {
    await completeSignIn(result);
    router.replace(routes.start);
  };
  return (
    <View style={styles.flex} testID="sign-in">
      <AppHeader title={t('signIn.title')} />
      <Screen>
        {signedOutReason === 'expired' ? <Banner tone="info" message={t('signIn.expired')} testID="sign-in-expired" /> : null}
        {signedOutReason === 'deleted' ? <Banner tone="ok" message={t('signIn.deleted')} testID="sign-in-deleted" /> : null}
        <Card accent="royal">
          <View style={styles.gap} testID="sign-in-phone">
            <Text variant="h2">{t('signIn.heading')}</Text>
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
        <Text variant="muted" align="center">
          {t('signIn.agree')}
        </Text>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 12 },
});

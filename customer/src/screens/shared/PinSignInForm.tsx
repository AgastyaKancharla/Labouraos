import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { errorText } from '@/api/errorText';
import { ApiError, isApiError } from '@/api/errors';
import type { AuthResult, PinStartState } from '@/api/types';
import { useCustomerApi } from '@/api/ApiProvider';
import { Banner, Button, CodeInput, Text } from '@/components';
import { Checkbox, MobileField } from '@/components/form';
import { useI18n } from '@/i18n';
import { isMobile } from '@/lib/validate';
import { callUrl, openUrl, useSupport } from './useSupport';

type Step = 'number' | PinStartState;

/**
 * PIN sign-in (owner, 10 Dec 2026, until WhatsApp codes are approved): mobile
 * number → a 4-digit PIN (made twice the first time, typed later). No code is
 * sent. "Forgot PIN?" and a number that already has a profile go to Laboura,
 * whose staff open a 30-minute window to set a new PIN.
 */
export function PinSignInForm({ onSignedIn, testID = 'pin-sign-in' }: { onSignedIn: (result: AuthResult) => Promise<void>; testID?: string }) {
  const { t } = useI18n();
  const api = useCustomerApi();
  const support = useSupport();
  const [phone, setPhone] = useState('');
  const [contactConsent, setContactConsent] = useState(false);
  const [step, setStep] = useState<Step>('number');
  const [pin, setPin] = useState('');
  const [pinAgain, setPinAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [help, setHelp] = useState(false);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(errorText(t, err));
      if (isApiError(err) && err.code === 'PIN_ALREADY_SET') setStep('enter_pin');
      if (isApiError(err) && err.code === 'PIN_NEEDS_HELP') setStep('needs_help');
      setPin('');
      setPinAgain('');
    } finally {
      setBusy(false);
    }
  };

  const start = () => {
    if (!isMobile(phone)) {
      setError(t('otp.invalidMobile'));
      return;
    }
    void run(async () => {
      const r = await api.pinStart(phone);
      setPin('');
      setPinAgain('');
      setStep(r.state);
      if (r.state === 'locked') setError(errorText(t, lockedError(r.lockedUntil)));
    });
  };

  const create = () => {
    if (pin.length !== 4 || pinAgain.length !== 4) return setError(t('pin.four'));
    if (pin !== pinAgain) return setError(t('pin.mismatch'));
    void run(async () => onSignedIn(await api.pinSet({ phone, pin, pinAgain, contactConsent })));
  };

  const enter = (value: string) => {
    if (value.length !== 4) return setError(t('pin.four'));
    void run(async () => onSignedIn(await api.pinSignIn({ phone, pin: value })));
  };

  const back = () => {
    setStep('number');
    setPin('');
    setPinAgain('');
    setError(null);
    setHelp(false);
  };

  return (
    <View style={styles.gap} testID={testID}>
      {step === 'number' ? (
        <>
          <MobileField label={t('otp.mobile')} value={phone} onChange={setPhone} required testID={`${testID}-mobile`} />
          <Checkbox label={t('otp.contactConsent')} checked={contactConsent} onChange={setContactConsent} testID={`${testID}-consent`} />
          <Button label={t('pin.continue')} onPress={start} loading={busy} disabled={!contactConsent} testID={`${testID}-continue`} />
        </>
      ) : null}

      {step === 'create_pin' ? (
        <>
          <Text variant="bodyStrong">{t('pin.createTitle')}</Text>
          <Text variant="muted">{t('pin.createWhy')}</Text>
          <CodeInput label={t('pin.enter')} value={pin} onChange={setPin} length={4} secure autoFocus testID={`${testID}-new`} />
          <CodeInput label={t('pin.again')} value={pinAgain} onChange={setPinAgain} length={4} secure testID={`${testID}-again`} />
          <Button label={t('pin.save')} onPress={create} loading={busy} testID={`${testID}-save`} />
        </>
      ) : null}

      {step === 'enter_pin' || step === 'locked' ? (
        <>
          <Text variant="bodyStrong">{t('pin.enterTitle')}</Text>
          <CodeInput label={t('pin.enter')} value={pin} onChange={setPin} onComplete={enter} length={4} secure autoFocus editable={!busy} testID={`${testID}-pin`} />
          <Button label={t('pin.signIn')} onPress={() => enter(pin)} loading={busy} testID={`${testID}-sign-in`} />
          <Button label={t('pin.forgot')} variant="secondary" onPress={() => setHelp(true)} testID={`${testID}-forgot`} />
        </>
      ) : null}

      {step === 'needs_help' ? <Banner tone="info" message={t('pin.needsHelp')} testID={`${testID}-needs-help`} /> : null}

      {error ? <Banner tone="error" message={error} testID={`${testID}-error`} /> : null}

      {help || step === 'needs_help' ? (
        <View style={styles.gap} testID={`${testID}-help`}>
          {help ? <Text variant="muted">{t('pin.forgotText')}</Text> : null}
          {support.phone ? <Button label={support.phone} variant="secondary" onPress={() => openUrl(callUrl(support.phone ?? ''))} testID={`${testID}-call`} /> : null}
        </View>
      ) : null}

      {step !== 'number' ? <Button label={t('pin.changeNumber')} variant="light" onPress={back} testID={`${testID}-change`} /> : null}
    </View>
  );
}

/** The `locked` answer of /auth/pin/start, shaped like the 429 so errorText words it the same way. */
function lockedError(lockedUntil: string | null): ApiError {
  return new ApiError({
    status: 429,
    messages: ['PIN locked'],
    body: { code: 'PIN_LOCKED', lockedUntil },
  });
}

const styles = StyleSheet.create({ gap: { gap: 12 } });

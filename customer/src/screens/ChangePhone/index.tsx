import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { isApiError } from '@/api/errors';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Button, Card, Screen, Text } from '@/components';
import { MobileField } from '@/components/form';
import { useI18n } from '@/i18n';
import { isMobile } from '@/lib/validate';
import { routes } from '@/navigation/routes';
import { OtpCodeCard } from '../shared/OtpCodeCard';

type Step = 'old' | 'new' | 'done';

/**
 * Change my mobile number (owner, 6 Dec 2026). The number signs me in and
 * gets my codes, so two codes: first one to the CURRENT number (step-up
 * change_phone), then one to the NEW number; the server moves the account and
 * my own records to it and tells the old number. Without the old SIM: "I
 * don't have my old number" asks an agent to call (callback profile_change).
 */
export default function ChangePhone() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { account, activeProfile, refreshAccount } = useAuth();
  const [step, setStep] = useState<Step>('old');
  const [notice, setNotice] = useState<string | null>(null);
  const [newPhone, setNewPhone] = useState('');
  const [doneLast4, setDoneLast4] = useState('');
  const [lost, setLost] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [lostError, setLostError] = useState<string | null>(null);
  const last4 = account?.phoneLast4 ?? '';

  /** The new number's errors in the person's words (never "who has it"). */
  const describe = (err: unknown): string => {
    if (isApiError(err)) {
      if (err.code === 'PHONE_IN_USE') return t('phone.inUse');
      if (err.code === 'VALIDATION_FAILED' && err.field<string>('field') === 'newPhone') return t('phone.sameNumber');
      if (err.code === 'STEP_UP_REQUIRED') return t('phone.expired');
    }
    return errorText(t, err);
  };

  /** The step-up ran out (5 minutes): start again with a code to the current number. */
  const backToStart = (err: unknown) => {
    if (isApiError(err) && err.code === 'STEP_UP_REQUIRED') {
      setStep('old');
      setNotice(t('phone.expired'));
    }
  };

  const askLost = async () => {
    setLost('sending');
    setLostError(null);
    try {
      await api.requestCallback({ profileId: activeProfile?.id ?? null, topic: 'profile_change', when: 'now', from: null, to: null, note: 'Wants to change: mobile number (lost old number)' });
      setLost('sent');
    } catch (e) {
      setLost('idle');
      setLostError(errorText(t, e));
    }
  };

  return (
    <View style={styles.flex} testID="change-phone">
      <AppHeader title={t('phone.title')} onBack={() => router.back()} showAccountActions />
      <Screen>
        {step === 'done' ? (
          <>
            <Banner tone="ok" title={t('phone.doneTitle')} message={t('phone.done', { last4: doneLast4 })} testID="phone-done" />
            <Button label={t('common.continue')} onPress={() => router.replace(routes.settings)} testID="phone-done-close" />
          </>
        ) : (
          <>
            <Text variant="muted">{t('phone.intro')}</Text>
            {notice ? <Banner tone="warn" message={notice} testID="phone-notice" /> : null}
            {step === 'old' ? (
              <Card key="old" title={t('phone.step1')} accent="royal">
                <OtpCodeCard
                  testID="phone-old"
                  send={(resendOf) => api.sendStepUp('change_phone', resendOf)}
                  submit={async (otp) => {
                    await api.verifyStepUp('change_phone', otp);
                    setNotice(null);
                    setStep('new');
                  }}
                  sendLabel={t('phone.sendOld', { last4 })}
                  submitLabel={t('common.continue')}
                  sentText={t('otp.sentTo', { last4 })}
                />
              </Card>
            ) : (
              <Card key="new" title={t('phone.step2')} accent="good">
                <OtpCodeCard
                  testID="phone-new"
                  send={async (resendOf) => {
                    try {
                      return await api.sendPhoneChangeOtp(newPhone, resendOf);
                    } catch (e) {
                      backToStart(e);
                      throw e;
                    }
                  }}
                  beforeSend={() => (!isMobile(newPhone) ? t('otp.invalidMobile') : account?.phone && account.phone === newPhone ? t('phone.sameNumber') : null)}
                  submit={async (otp) => {
                    try {
                      await api.verifyPhoneChange({ newPhone, requestId: otp.requestId, code: otp.code });
                    } catch (e) {
                      backToStart(e);
                      throw e;
                    }
                    await refreshAccount();
                    setDoneLast4(newPhone.slice(-4));
                    setStep('done');
                  }}
                  describeError={describe}
                  sendLabel={t('phone.sendNew')}
                  submitLabel={t('phone.verifyNew')}
                  sentText={t('phone.sentNew', { last4: newPhone.slice(-4) })}
                  onChangeNumber={() => undefined}
                >
                  <MobileField label={t('phone.newNumber')} value={newPhone} onChange={setNewPhone} required testID="phone-new-number" />
                </OtpCodeCard>
              </Card>
            )}
            <Card title={t('phone.lostOld')} accent="gold" testID="phone-lost">
              {lost === 'sent' ? (
                <Banner tone="ok" message={t('phone.lostSent')} testID="phone-lost-sent" />
              ) : (
                <View style={styles.gap}>
                  <Text variant="muted">{t('phone.lostBody')}</Text>
                  {lostError ? <Banner tone="error" message={lostError} testID="phone-lost-error" /> : null}
                  <Button label={t('details.askSend')} variant="secondary" loading={lost === 'sending'} onPress={() => void askLost()} testID="phone-lost-send" />
                </View>
              )}
            </Card>
          </>
        )}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 }, gap: { gap: 12 } });

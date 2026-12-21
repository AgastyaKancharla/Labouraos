import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { useAuth } from '@/auth/AuthProvider';
import { Banner, Button, Text } from '@/components';
import { useI18n } from '@/i18n';
import { OtpCodeCard } from './OtpCodeCard';

/**
 * Partner test (21 Dec 2026): a changed UPI ID or bank account waits 48 hours before it is used. During
 * that wait the owner (who may have got the "Payout details changed" message without making the change)
 * cancels it here: the PIN in PIN sign-in, a code to his number otherwise (step-up `payout_details`),
 * and the earlier details are used again. Shown only while the server says the change can be cancelled.
 */
export function PayoutChangeCancel({ profileId, cancellable, onCancelled, testID }: { profileId: string; cancellable: boolean; onCancelled: () => void; testID: string }) {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { account } = useAuth();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  // The "cancelled" line stays after the screen reloads (the change is then no longer cancellable).
  if (done) return <Banner tone="ok" message={t('payoutchange.cancelled', { value: done })} testID={`${testID}-done`} />;
  if (!cancellable) return null;
  if (!open) return <Button label={t('payoutchange.cancel')} variant="secondary" onPress={() => setOpen(true)} testID={testID} />;
  return (
    <View style={styles.gap} testID={`${testID}-confirm`}>
      <Text variant="bodyStrong">{t('payoutchange.cancelTitle')}</Text>
      <Text variant="muted">{t('payoutchange.cancelBody')}</Text>
      <OtpCodeCard
        testID={`${testID}-otp`}
        stepUp
        send={(resendOf) => api.sendStepUp('payout_details', resendOf)}
        submit={async (proof) => {
          const back = await api.cancelPayoutChange(profileId, proof);
          setDone(back.masked);
          onCancelled();
        }}
        sendLabel={t('payoutchange.sendCode', { last4: account?.phoneLast4 ?? '' })}
        submitLabel={t('payoutchange.cancel')}
        sentText={t('otp.sentTo', { last4: account?.phoneLast4 ?? '' })}
        describeError={(err) => errorText(t, err)}
      />
      <Button label={t('payoutchange.keep')} variant="secondary" onPress={() => setOpen(false)} testID={`${testID}-keep`} />
    </View>
  );
}

const styles = StyleSheet.create({ gap: { gap: 10 } });

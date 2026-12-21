import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import type { SheetLink } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Button, Card, HeroCard, ListRow, LoadingState, Screen, Text, TextField } from '@/components';
import { RadioGroup } from '@/components/form';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';
import { stepErrorText } from '@/verify/errors';
import { useStepsApi } from '@/verify/StepsApiProvider';
import { tokenFromLink } from '@/verify/stepsApi';
import type { PartnerPayout } from '@/verify/types';
import { OtpCodeCard } from '../shared/OtpCodeCard';
import { ACCOUNT_PATTERN, IFSC_PATTERN, UPI_PATTERN } from '../Verify/PartnerSteps';

/**
 * 3 Dec 2026 (launch list item 28): a job seeker (refunds, rewards) or a business owner (refunds)
 * adds where Laboura sends money: a UPI ID (preferred) or a bank account in their own name. The app
 * gets its own payout-details link (no WhatsApp sent) and uses the same endpoints as the P08 page,
 * so the code to the number on record, the name check and the waiting time all stay the server's.
 * The full value is never kept on the phone after saving: only the masked copy is shown.
 * Partner test (21 Dec 2026): the page opens only after the PIN or a fresh code (step-up `payout_details`).
 */
export default function PayoutScreen() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const steps = useStepsApi();
  const { activeProfile, account: me } = useAuth();
  const isJobSeeker = activeProfile?.kind === 'job_seeker';
  const isPartner = activeProfile?.kind === 'referral_partner';
  const isBranchOrStaff = activeProfile?.kind === 'business' && ((activeProfile.businessRole ?? 'owner') !== 'owner' || Boolean(activeProfile.branchName));
  // 6 Dec 2026 (v3): a referral partner changes his UPI ID here too; the server keeps the 48-hour wait.
  const profileId = activeProfile && !isBranchOrStaff ? activeProfile.id : null;

  // Partner test (21 Dec 2026): someone holding an unlocked phone must not reach this page. The PIN (PIN
  // sign-in) or a fresh code to the number (step-up `payout_details`) comes first; the server then gives
  // the link and uses the step-up up, so a failed page asks for it again.
  const [link, setLink] = useState<SheetLink | null>(null);
  const token = link ? tokenFromLink(link.url) : null;
  const details = useQuery({
    queryKey: ['payout', 'details', token],
    queryFn: () => steps.payoutDetails(token!),
    enabled: Boolean(token),
    retry: false,
  });

  const [method, setMethod] = useState<'upi' | 'bank'>('upi');
  const [upiId, setUpiId] = useState('');
  const [account, setAccount] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [saved, setSaved] = useState<{
    maskedValue: string;
    status: string;
  } | null>(null);

  const cleanUpi = upiId.trim();
  const cleanIfsc = ifsc.trim().toUpperCase();
  const valid = method === 'upi' ? UPI_PATTERN.test(cleanUpi) : ACCOUNT_PATTERN.test(account) && IFSC_PATTERN.test(cleanIfsc);
  const payout: PartnerPayout = method === 'upi' ? { method: 'upi', upiId: cleanUpi } : { method: 'bank', accountNumber: account, ifsc: cleanIfsc };

  let body;
  if (isBranchOrStaff) body = <Banner tone="info" message={t('payout.ownerOnly')} testID="payout-owner-only" />;
  else if (!profileId) body = <LoadingState label={t('payout.loading')} />;
  else if (!link) {
    body = (
      <Card title={t('payoutchange.confirmTitle')} accent="royal" testID="payout-confirm">
        <OtpCodeCard
          testID="payout-stepup"
          stepUp
          send={(resendOf) => api.sendStepUp('payout_details', resendOf)}
          submit={async (proof) => setLink(await api.payoutLink(profileId, proof))}
          sendLabel={t('payoutchange.sendCode', { last4: me?.phoneLast4 ?? '' })}
          submitLabel={t('payoutchange.continue')}
          sentText={t('otp.sentTo', { last4: me?.phoneLast4 ?? '' })}
          describeError={(err) => errorText(t, err)}
        >
          <Text variant="muted">{t('payoutchange.confirmBody')}</Text>
        </OtpCodeCard>
      </Card>
    );
  } else if (details.isLoading) body = <LoadingState label={t('payout.loading')} />;
  else if (details.isError || !token || !details.data) {
    body = (
      <View style={styles.gap}>
        <Banner tone="error" message={t('payout.failed')} testID="payout-failed" />
        <Button label={t('payoutchange.again')} onPress={() => setLink(null)} testID="payout-retry" />
      </View>
    );
  } else if (saved) {
    body = (
      <View style={styles.gap} testID="payout-done">
        <HeroCard eyebrow={t('payout.title')} title={t('payout.savedTitle')} />
        {saved.status === 'flagged' ? (
          <Banner tone="warn" message={t('payout.mismatch')} testID="payout-mismatch" />
        ) : (
          <Text variant="muted">{t('payout.savedBody', { value: saved.maskedValue })}</Text>
        )}
        <Card>
          <ListRow title={t('payout.title')} subtitle={saved.maskedValue} last />
        </Card>
        <Button variant="secondary" label={t('payout.home')} onPress={() => router.replace(routes.home)} testID="payout-home" />
      </View>
    );
  } else {
    const phone = details.data.maskedPhone;
    body = (
      <View style={styles.gap} testID="payout-form">
        <Text variant="muted">{isJobSeeker ? t('payout.introRefund') : t('payout.intro')}</Text>
        {isPartner ? <Banner tone="info" message={t('earn.changeRule')} testID="payout-partner-rule" /> : null}
        <Card>
          <View style={styles.gap}>
            <RadioGroup
              label={t('rp.method')}
              value={method}
              onChange={setMethod}
              options={[
                { value: 'upi', label: t('rp.methodUpi') },
                { value: 'bank', label: t('rp.methodBank') },
              ]}
              testID="payout-method"
            />
            {method === 'upi' ? (
              <TextField
                label={t('rp.upiId')}
                value={upiId}
                onChangeText={setUpiId}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                keyboardType="email-address"
                maxLength={320}
                testID="payout-upi-id"
              />
            ) : (
              <>
                <TextField
                  label={t('rp.account')}
                  value={account}
                  onChangeText={(v) => setAccount(v.replace(/\D/g, '').slice(0, 18))}
                  keyboardType="number-pad"
                  autoComplete="off"
                  maxLength={18}
                  testID="payout-account"
                />
                <TextField
                  label={t('rp.ifsc')}
                  value={ifsc}
                  onChangeText={(v) =>
                    setIfsc(
                      v
                        .toUpperCase()
                        .replace(/[^A-Z0-9]/g, '')
                        .slice(0, 11),
                    )
                  }
                  autoCapitalize="characters"
                  autoCorrect={false}
                  autoComplete="off"
                  maxLength={11}
                  testID="payout-ifsc"
                />
              </>
            )}
          </View>
        </Card>
        <Card title={t('payout.confirmTitle')} accent="royal">
          <OtpCodeCard
            testID="payout-otp"
            send={() => steps.sendPayoutOtp(token)}
            beforeSend={() => (valid ? null : t('payout.pickFirst'))}
            submit={async (proof) => {
              if (!valid) throw new Error(t('payout.pickFirst'));
              const result = await steps.submitPayout(token, proof.requestId, proof.code, payout);
              setUpiId('');
              setAccount('');
              setSaved(result);
            }}
            sendLabel={t('payout.send')}
            submitLabel={t('payout.submit')}
            sentText={t('payout.codeSent', { phone })}
            describeError={(err) => stepErrorText(t, err)}
          >
            <Text variant="muted">{t('payout.codeIntro', { phone })}</Text>
          </OtpCodeCard>
        </Card>
      </View>
    );
  }

  return (
    <View style={styles.flex} testID="payout">
      <AppHeader title={isJobSeeker ? t('payout.titleRefund') : t('payout.title')} onBack={() => router.back()} />
      <Screen>{body}</Screen>
    </View>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 }, gap: { gap: 14 } });

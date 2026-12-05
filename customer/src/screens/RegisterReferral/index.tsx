import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Button, Card, ErrorState, LoadingState, Screen, Text, TextField } from '@/components';
import { Checkbox, MobileField, PinField, RadioGroup, SelectField, type Choice } from '@/components/form';
import { useI18n } from '@/i18n';
import { goOnAfterRegister } from '../shared/afterRegister';
import { MESSAGE_LANGUAGE } from '@/api/types';
import { areaFromLocation } from '@/lib/areaFromLocation';
import { colors } from '@/theme';
import { clearDraft, useDraft } from '@/lib/drafts';
import { rupees } from '@/lib/money';
import { REFERRAL_REWARD_PAISE } from '@/api/live';
import { RegisterOtpStep } from '../shared/RegisterOtpStep';
import { businessTypeChoices } from '../shared/choices';
import { emptyReferral, toReferralForm, validateReferral, type ReferralErrors } from './form';
import { fill, usePrefill } from '@/lib/prefill';


/**
 * Referral partner registration, native (proposal 2.3): individual or
 * business, area. Then terms and call-recording consent, selfie,
 * ID check and UPI (checked against the name on the ID) in the secure sheet.
 * The reward (₹150 from 28 Nov; the server's figure) is earned when a referred job seeker JOINS a job, never for
 * referring yourself.
 */
export default function RegisterReferral() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { account, refreshAccount, setActiveProfileId } = useAuth();
  const [draft, setDraft, ready] = useDraft('referral_partner', emptyReferral(MESSAGE_LANGUAGE, account?.name ?? ''));
  // 2 Dec: "Welcome back" — start from my own details on another profile (?from=…).
  const fromKind = usePrefill(ready, setDraft, (d, x) => ({
    ...d,
    name: fill(d.name, x.name),
    businessName: fill(d.businessName, x.businessName),
    area: fill(d.area, x.area),
    pincode: fill(d.pincode, x.pincode),
    pin: d.pin ?? (x.latitude !== null && x.longitude !== null ? { latitude: x.latitude, longitude: x.longitude } : null),
  }));
  const [step, setStep] = useState<'form' | 'otp'>('form');
  const options = useQuery({ queryKey: queryKeys.formOptions, queryFn: () => api.formOptions(), staleTime: 60 * 60_000 });
  // Start the name from the Google / Apple account name, once it is known.
  const accountName = account?.name ?? '';
  useEffect(() => {
    if (ready && accountName) setDraft((d) => (d.name ? d : { ...d, name: accountName }));
  }, [ready, accountName, setDraft]);
  const set = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) => setDraft((d) => ({ ...d, [key]: value }));
  // 2 Dec: once Save has been tried, each red message goes away as soon as its field is filled in
  // (typed, picked or filled by Locate me), and only the ones still wrong stay.
  const [tried, setTried] = useState(false);
  const errors: ReferralErrors = tried ? validateReferral(draft) : {};
  const err = (key: keyof typeof draft) => (errors[key] ? t(errors[key]!) : null);
  const header = <AppHeader title={t('referral.title')} onBack={() => router.back()} />;

  if (!ready || options.isLoading) {
    return (
      <View style={styles.flex}>
        {header}
        <LoadingState />
      </View>
    );
  }
  if (options.isError || !options.data) {
    return (
      <View style={styles.flex}>
        {header}
        <ErrorState error={options.error} onRetry={() => void options.refetch()} />
      </View>
    );
  }
  const areas = options.data.areas;
  const areaChoices: Choice[] = areas.map((a) => ({ value: a.name, label: a.name }));

  const review = () => {
    setTried(true);
    const found = validateReferral(draft);
    if (Object.keys(found).length === 0) setStep('otp');
  };

  if (step === 'otp') {
    return (
      <View style={styles.flex}>
        {header}
        <Screen>
          <RegisterOtpStep
            testID="ref-register"
            onBack={() => setStep('form')}
            submit={async (otp) => {
              const result = await api.registerReferralPartner(toReferralForm(draft, areas, account?.phone ?? null), otp);
              await clearDraft('referral_partner');
              // 1 Dec (Agastya): straight into the app; Home shows what is left to do (verify, pay, agreement).
              await goOnAfterRegister(result, 'referral_registration', refreshAccount, setActiveProfileId);
            }}
          />
        </Screen>
      </View>
    );
  }

  return (
    <View style={styles.flex} testID="ref-form">
      {header}
      <Screen>
        {fromKind ? <Banner tone="ok" message={t('back.prefilled', { kind: t(`back.kind.${fromKind}`) })} testID="ref-prefilled" /> : null}
        <Banner tone="info" message={t('referral.howItWorks', { amount: rupees(options.data?.referral?.rewardPaise ?? REFERRAL_REWARD_PAISE) })} />
        <Card accent="good">
          <View style={styles.gap}>
            <TextField label={t('referral.name')} value={draft.name} onChangeText={(v) => set('name', v)} error={err('name')} required testID="ref-name" />
            <RadioGroup
              label={t('referral.type')}
              value={draft.partnerType || null}
              onChange={(v) => set('partnerType', v)}
              options={[
                { value: 'individual', label: t('referral.individual') },
                { value: 'business', label: t('referral.business') },
              ]}
              testID="ref-type"
            />
            {errors.partnerType ? <Text variant="small" style={styles.errorText} testID="ref-type-error">{t(errors.partnerType)}</Text> : null}
            {draft.partnerType === 'individual' ? (
              <SelectField
                label={t('referral.whatYouDo')}
                value={draft.individualKind}
                choices={(['auto_driver', 'shop_staff', 'shop_owner', 'security_guard', 'existing_worker', 'other'] as const).map((v) => ({ value: v, label: t(`refKind.${v}`) }))}
                onChange={(v) => set('individualKind', v)}
                required
                error={err('individualKind')}
                testID="ref-kind"
              />
            ) : null}
            {draft.partnerType === 'business' ? (
              <>
                <SelectField label={t('business.type')} value={draft.businessType} choices={businessTypeChoices(t)} onChange={(v) => set('businessType', v)} required error={err('businessType')} testID="ref-biz-type" />
                <TextField label={t('business.boardName')} value={draft.businessName} onChangeText={(v) => set('businessName', v)} error={err('businessName')} required testID="ref-biz-name" />
              </>
            ) : null}
            <SelectField
              label={t('form.area')}
              value={draft.area}
              choices={areaChoices}
              onChange={(v) => {
                const area = areas.find((a) => a.name === v);
                setDraft((d) => ({ ...d, area: v, pincode: d.pincode || area?.pincode || '' }));
              }}
              required
              error={err('area')}
              testID="ref-area"
            />
            <TextField label={t('form.pincode')} value={draft.pincode} onChangeText={(v) => set('pincode', v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" error={err('pincode')} testID="ref-pincode" />
            <PinField label={t('referral.pin')} value={draft.pin} onChange={(v, found) => {
                if (!v) return set('pin', v);
                // 1 Dec: Locate me also fills the area and pin code (the person can still change them).
                const place = areaFromLocation(areas, v, found?.postalCode);
                setDraft((d) => ({ ...d, pin: v, area: place.area ?? d.area, pincode: place.pincode ?? d.pincode }));
              }} testID="ref-pin" />
            <Checkbox label={t('referral.whatsappSame')} checked={draft.whatsappSame} onChange={(v) => set('whatsappSame', v)} testID="ref-wa-same" />
            {!draft.whatsappSame ? (
              <MobileField label={t('referral.whatsapp')} value={draft.whatsappPhone} onChange={(v) => set('whatsappPhone', v)} required error={err('whatsappPhone')} testID="ref-wa" />
            ) : null}
          </View>
        </Card>
        {Object.keys(errors).length > 0 ? <Banner tone="error" message={t('form.fixMarked')} testID="ref-errors" /> : null}
        <Button label={t('referral.save')} onPress={review} testID="ref-submit" />
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 14 },
  errorText: { color: colors.tomato },
});

import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Card, ErrorState, HeroCard, heroText, Icon, LoadingState, Screen, Text, TextField } from '@/components';
import { ChoiceCards, SectionLabel, StepHeading, TileGrid, Wizard, stepHasError, type Opt, type WizardStep } from '@/components/wizard';
import { MobileField, PinField, SelectField, type Choice } from '@/components/form';
import { useI18n } from '@/i18n';
import { goOnAfterRegister } from '../shared/afterRegister';
import { MESSAGE_LANGUAGE } from '@/api/types';
import { areaFromLocation } from '@/lib/areaFromLocation';
import { colors, radius } from '@/theme';
import { clearDraft, useDraft } from '@/lib/drafts';
import { rupees } from '@/lib/money';
import { REFERRAL_REWARD_PAISE } from '@/api/live';
import { RegisterOtpStep } from '../shared/RegisterOtpStep';
import { businessTypeChoices } from '../shared/choices';
import { emptyReferral, toReferralForm, validateReferral, type ReferralErrors } from './form';
import { fill, usePrefill } from '@/lib/prefill';

const KIND_EMOJI = { auto_driver: '🛺', shop_staff: '🧑‍💼', shop_owner: '🏪', security_guard: '🛡️', existing_worker: '👷', other: '➕' } as const;
const BIZ_EMOJI: Record<string, string> = {
  restaurant_hotel: '🍽️', bakery: '🥐', retail_shop: '🏪', supermarket: '🛒', apartment_society: '🏢', office: '💼', factory: '🏭',
  warehouse: '📦', hospital_clinic: '🏥', construction: '🏗️', security_agency: '🛡️', salon: '💇', other: '➕',
};
const STEP_FIELDS = [['name', 'partnerType'], ['individualKind', 'businessType', 'businessName'], ['area', 'pincode'], ['whatsappPhone']];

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
  // 7 Dec: one small step at a time. A step shows its red messages only once Continue was pressed on it,
  // and each goes away as soon as its field is filled in (typed, picked or filled by Locate me).
  const [index, setIndex] = useState(0);
  const [triedSteps, setTriedSteps] = useState<number[]>([]);
  const found: ReferralErrors = validateReferral(draft);
  const errors: ReferralErrors = {};
  for (const k of Object.keys(found) as (keyof ReferralErrors)[]) {
    if (triedSteps.some((s) => STEP_FIELDS[s]!.includes(k))) errors[k] = found[k];
  }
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
  const individual = draft.partnerType === 'individual';
  const business = draft.partnerType === 'business';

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

  const kindOpts: Opt[] = (['auto_driver', 'shop_staff', 'shop_owner', 'security_guard', 'existing_worker', 'other'] as const).map((v) => ({ value: v, label: t(`refKind.${v}`), emoji: KIND_EMOJI[v] }));
  const bizOpts: Opt[] = businessTypeChoices(t).map((c) => ({ value: c.value, label: c.label, emoji: BIZ_EMOJI[c.value] }));
  const kindLabel = kindOpts.find((o) => o.value === draft.individualKind)?.label ?? '';
  const bizLabel = bizOpts.find((o) => o.value === draft.businessType)?.label ?? '';
  const last4 = account?.phoneLast4 ?? '';
  const amount = rupees(options.data.referral?.rewardPaise ?? REFERRAL_REWARD_PAISE);

  const stepErr = (key: keyof ReferralErrors, testID: string) =>
    errors[key] ? <Text variant="small" accessibilityRole="alert" style={styles.errorText} testID={testID}>{t(errors[key]!)}</Text> : null;

  const pencil = (to: number, what: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={t('wizref.change', { what })} onPress={() => setIndex(to)} style={styles.pencil} testID={`ref-edit-${to + 1}`}>
      <Icon name="pencil" size={17} color={colors.blue} />
    </Pressable>
  );
  const summaryRow = (to: number, label: string, value: string, first = false) => (
    <View style={[styles.sumRow, !first && styles.sumRowLine]}>
      <View style={styles.flex}>
        <Text variant="tiny">{label}</Text>
        <Text variant="bodyStrong" testID={`ref-sum-${to + 1}`}>{value}</Text>
      </View>
      {pencil(to, label)}
    </View>
  );

  const steps: WizardStep[] = [
    {
      key: 'you',
      title: t('wizref.stepYou'),
      fields: STEP_FIELDS[0]!,
      render: () => (
        <>
          {fromKind ? <Banner tone="ok" message={t('back.prefilled', { kind: t(`back.kind.${fromKind}`) })} testID="ref-prefilled" /> : null}
          <HeroCard title={t('wizref.earnTitle', { amount })}>
            <Text style={heroText.soft}>{t('referral.howItWorks', { amount })}</Text>
          </HeroCard>
          <StepHeading title={t('wizref.nameQ')} />
          <TextField label={t('referral.name')} value={draft.name} onChangeText={(v) => set('name', v)} error={err('name')} required testID="ref-name" />
          <SectionLabel>{t('referral.type')}</SectionLabel>
          <ChoiceCards
            value={draft.partnerType || null}
            onChange={(v) => set('partnerType', v as 'individual' | 'business')}
            options={[
              { value: 'individual', label: t('referral.individual'), hint: [t('refKind.auto_driver'), t('refKind.shop_staff'), t('refKind.existing_worker')].join(', ') },
              { value: 'business', label: t('referral.business'), hint: [t('bizType.retail_shop'), t('bizType.security_agency'), t('bizType.office')].join(', ') },
            ]}
            testID="ref-type"
          />
          {stepErr('partnerType', 'ref-type-error')}
        </>
      ),
    },
    {
      key: 'what',
      title: t('wizref.stepWhat'),
      fields: STEP_FIELDS[1]!,
      render: () => (
        <>
          <StepHeading title={business ? t('wizref.bizQ') : t('referral.whatYouDo')} subtitle={business ? undefined : t('wizref.whatSub')} />
          {business ? (
            <>
              <TileGrid values={draft.businessType ? [draft.businessType] : []} onChange={(v) => v[0] && set('businessType', v[0] as typeof draft.businessType)} options={bizOpts} max={1} testID="ref-biz-type" />
              {stepErr('businessType', 'ref-biz-type-error')}
              <TextField label={t('business.boardName')} value={draft.businessName} onChangeText={(v) => set('businessName', v)} error={err('businessName')} required testID="ref-biz-name" />
            </>
          ) : (
            <>
              <TileGrid values={draft.individualKind ? [draft.individualKind] : []} onChange={(v) => v[0] && set('individualKind', v[0] as typeof draft.individualKind)} options={kindOpts} max={1} testID="ref-kind" />
              {stepErr('individualKind', 'ref-kind-error')}
            </>
          )}
        </>
      ),
    },
    {
      key: 'where',
      title: t('wizref.stepWhere'),
      fields: STEP_FIELDS[2]!,
      render: () => (
        <>
          <StepHeading title={t('wizref.whereQ')} subtitle={t('wizref.whereSub')} />
          <PinField
            label={t('referral.pin')}
            value={draft.pin}
            onChange={(v, foundAt) => {
              if (!v) return set('pin', v);
              // 1 Dec: Locate me also fills the area and pin code (the person can still change them).
              const place = areaFromLocation(areas, v, foundAt?.postalCode);
              setDraft((d) => ({ ...d, pin: v, area: place.area ?? d.area, pincode: place.pincode ?? d.pincode }));
            }}
            testID="ref-pin"
          />
          <Text variant="muted" align="center">{t('wizref.typeIt')}</Text>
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
        </>
      ),
    },
    {
      key: 'check',
      title: t('wizref.stepCheck'),
      fields: STEP_FIELDS[3]!,
      render: () => (
        <>
          <StepHeading title={t('wizref.checkQ')} />
          <SectionLabel>{t('referral.whatsapp')}</SectionLabel>
          <ChoiceCards
            value={draft.whatsappSame ? 'same' : 'other'}
            onChange={(v) => set('whatsappSame', v === 'same')}
            options={[
              { value: 'same', label: t('wizref.waSame'), hint: last4 ? `+91 ••••••${last4}` : undefined },
              { value: 'other', label: t('wizref.waOther') },
            ]}
            testID="ref-wa-choice"
          />
          {!draft.whatsappSame ? (
            <MobileField label={t('referral.whatsapp')} value={draft.whatsappPhone} onChange={(v) => set('whatsappPhone', v)} required error={err('whatsappPhone')} testID="ref-wa" />
          ) : null}
          <Card>
            {summaryRow(0, t('wizref.sumName'), [draft.name.trim(), individual ? t('referral.individual') : business ? t('referral.business') : ''].filter(Boolean).join(' · '), true)}
            {summaryRow(1, t('wizref.stepWhat'), business ? [bizLabel, draft.businessName.trim()].filter(Boolean).join(' · ') : kindLabel)}
            {summaryRow(2, t('wizref.sumWhere'), [draft.area, draft.pincode].filter(Boolean).join(' · '))}
          </Card>
          <Card>
            <Text variant="bodyStrong">{t('wizref.nextTitle')}</Text>
            <Text variant="muted">{t('referral.nextSteps')}</Text>
          </Card>
        </>
      ),
    },
  ];

  const current = steps[index]!;
  return (
    <Wizard
      title={t('referral.title')}
      steps={steps}
      index={index}
      onIndex={setIndex}
      validate={() => found}
      onTry={() => setTriedSteps((s) => (index === steps.length - 1 ? [0, 1, 2, 3] : s.includes(index) ? s : [...s, index]))}
      onFinish={() => setStep('otp')}
      finishLabel={t('referral.save')}
      onExit={() => router.back()}
      top={stepHasError(current, errors) ? <Banner tone="error" message={t('form.fixMarked')} testID="ref-errors" /> : null}
      testID="ref-form"
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  errorText: { color: colors.tomato },
  sumRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  sumRowLine: { borderTopWidth: 1, borderTopColor: colors.border },
  pencil: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: colors.blue100, alignItems: 'center', justifyContent: 'center' },
});

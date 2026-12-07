import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, ErrorState, Icon, LoadingState, Screen, Text, TextField } from '@/components';
import { Checkbox, SelectField, TimeField, PinField, todayKeyIst, type Choice } from '@/components/form';
import { ChoiceCards, ChoicePills, SectionLabel, StepHeading, TileGrid, Wizard, stepHasError, type WizardStep } from '@/components/wizard';
import { useI18n } from '@/i18n';
import { goOnAfterRegister } from '../shared/afterRegister';
import { areaFromLocation } from '@/lib/areaFromLocation';
import { colors, fonts, radius } from '@/theme';
import { clearDraft, useDraft } from '@/lib/drafts';
import { RegisterOtpStep } from '../shared/RegisterOtpStep';
import { businessTypeChoices, contactRoleChoices, heardFromChoices } from '../shared/choices';
import { BUSINESS_TYPE_OTHER_MAX, OTHER_STAFF_TRADE, emptyBusiness, emptyStaffRow, staffTradeName, toBusinessForm, validateBusiness, type BusinessErrors } from './form';
import { FieldError, StaffRoleCard } from './StaffRoleCard';
import { fill, usePrefill } from '@/lib/prefill';

/**
 * Business registration, native (proposal 2.2): contact person, the
 * business, address and pin, optional documents, staff needed (each row
 * becomes a draft vacancy) and billing email. The contact person's phone is
 * the verified sign-in number. Then the agreement opens in the secure sheet,
 * signed by OTP. A business sees no candidate until the verification visit
 * and the Team Lead's approval — the app says so plainly.
 *
 * 7 Dec 2026 (owner): one small step at a time — About you, Your business, Size, Shop address,
 * Staff you need, Papers (skippable), Check and save. The draft, the validator, the payload and
 * the agreement/OTP step are the same as before; the Wizard only paces them.
 */
export default function RegisterBusiness() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { refreshAccount, setActiveProfileId } = useAuth();
  const [draft, setDraft, ready] = useDraft('business', emptyBusiness());
  // 2 Dec: "Welcome back" — start from my own details on another profile (?from=…).
  const fromKind = usePrefill(ready, setDraft, (d, x) => ({
    ...d,
    contactName: fill(d.contactName, x.name),
    area: fill(d.area, x.area),
    pincode: fill(d.pincode, x.pincode),
    pin: d.pin ?? (x.latitude !== null && x.longitude !== null ? { latitude: x.latitude, longitude: x.longitude } : null),
  }));
  const [step, setStep] = useState<'form' | 'otp'>('form');
  const [index, setIndex] = useState(0);
  const [showLegal, setShowLegal] = useState(false);
  const options = useQuery({ queryKey: queryKeys.formOptions, queryFn: () => api.formOptions(), staleTime: 60 * 60_000 });
  const today = todayKeyIst();
  const set = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) => setDraft((d) => ({ ...d, [key]: value }));
  // 2 Dec: once Continue has been tried on a step, each red message goes away as soon as its field is
  // filled in (typed, picked or filled by Locate me), and only the ones still wrong stay.
  const [tried, setTried] = useState<number[]>([]);
  const errors: BusinessErrors = tried.includes(index) ? validateBusiness(draft) : {};
  const err = (key: string) => (errors[key] ? t(errors[key]!) : null);
  const header = <AppHeader title={t('business.title')} onBack={() => router.back()} />;

  // An older draft can hold a job row with no job picked next to filled ones: such a row has no card, so drop it.
  useEffect(() => {
    if (!ready) return;
    setDraft((d) => (d.staffNeeded.some((r) => r.trade) && d.staffNeeded.some((r) => !r.trade) ? { ...d, staffNeeded: d.staffNeeded.filter((r) => r.trade) } : d));
  }, [ready, setDraft]);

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

  const { areas, trades } = options.data;
  const areaChoices: Choice[] = areas.map((a) => ({ value: a.name, label: a.name }));
  const setRow = (i: number, patch: Partial<(typeof draft.staffNeeded)[number]>) =>
    setDraft((d) => ({ ...d, staffNeeded: d.staffNeeded.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const pickedTrades = draft.staffNeeded.filter((r) => r.trade).map((r) => r.trade);
  const pickTrades = (values: string[]) => {
    const added = values.find((v) => !pickedTrades.includes(v));
    const removed = pickedTrades.filter((p) => !values.includes(p));
    setDraft((d) => {
      let rows = d.staffNeeded.filter((r) => !removed.includes(r.trade));
      if (added) rows = [...rows.filter((r) => r.trade), { ...emptyStaffRow(), trade: added }];
      return { ...d, staffNeeded: rows };
    });
  };

  const review = () => {
    setTried((x) => (x.includes(index) ? x : [...x, index]));
    const found = validateBusiness(draft);
    if (Object.keys(found).length === 0) setStep('otp');
  };

  if (step === 'otp') {
    return (
      <View style={styles.flex}>
        {header}
        <Screen>
          <RegisterOtpStep
            testID="biz-register"
            onBack={() => setStep('form')}
            submit={async (otp) => {
              const result = await api.registerBusiness(toBusinessForm(draft, areas), otp);
              await clearDraft('business');
              // 1 Dec (Agastya): straight into the app; Home shows what is left to do (verify, pay, agreement).
              await goOnAfterRegister(result, 'business_agreement', refreshAccount, setActiveProfileId);
            }}
          />
        </Screen>
      </View>
    );
  }

  /** The step's own words, plus the red banner when the person pressed Continue with something still wrong. */
  const body = (stepFields: string[], content: ReactNode) => (
    <>
      {content}
      {stepHasError({ key: '', title: '', fields: stepFields, render: () => null }, errors) ? <Banner tone="error" message={t('form.fixMarked')} testID="biz-errors" /> : null}
    </>
  );

  const docsOn = !draft.noDocuments;
  const legalOpen = showLegal || draft.legalName !== '';
  const peopleLine = [draft.employeeBand ? t('business.peopleBand', { band: draft.employeeBand }) : '', draft.yearsBand ? t(`yearsBand.${draft.yearsBand}`) : ''].filter(Boolean).join(' · ');
  const docsAdded = [draft.gstin, draft.fssai, draft.shopEstablishment, draft.udyamOrTradeLicence, draft.pan].filter((v) => v.trim()).length;
  const summary: { key: string; step: number; label: string; value: string }[] = [
    { key: 'you', step: 0, label: t('wizbiz.sumYou'), value: [draft.contactName.trim(), draft.contactRole ? t(`contactRole.${draft.contactRole}`) : ''].filter(Boolean).join(' · ') },
    { key: 'business', step: 1, label: t('business.sectionBusiness'), value: [draft.boardName.trim(), draft.businessType === 'other' && (draft.businessTypeOther ?? '').trim() ? (draft.businessTypeOther ?? '').trim() : draft.businessType ? t(`bizType.${draft.businessType}`) : ''].filter(Boolean).join(' · ') },
    { key: 'size', step: 2, label: t('wizbiz.sumSize'), value: peopleLine },
    { key: 'address', step: 3, label: t('business.sectionAddress'), value: [draft.shopNumber.trim(), draft.street.trim(), `${draft.area} ${draft.pincode}`.trim()].filter(Boolean).join(', ') },
    { key: 'staff', step: 4, label: t('business.sectionStaff'), value: draft.staffNeeded.filter((r) => r.trade).map((r) => `${staffTradeName(r) || t('wizbiz.tradeOther')} × ${r.count ?? 1}`).join(' · ') },
    { key: 'papers', step: 5, label: t('wizbiz.sumPapers'), value: draft.noDocuments ? t('business.noDocuments') : docsAdded > 0 ? t('wizbiz.sumPapersAdded', { n: docsAdded }) : t('wizbiz.sumPapersNone') },
  ];

  const steps: WizardStep[] = [
    {
      key: 'you',
      title: t('wizbiz.t1'),
      fields: ['contact'],
      render: () =>
        body(
          ['contact'],
          <>
            <StepHeading title={t('wizbiz.youQ')} subtitle={t('wizbiz.youSub')} />
            <TextField label={t('business.contactName')} value={draft.contactName} onChangeText={(v) => set('contactName', v)} error={err('contactName')} required testID="biz-contact-name" />
            <SectionLabel>{t('business.contactRole')}</SectionLabel>
            <ChoiceCards value={draft.contactRole || null} onChange={(v) => set('contactRole', v as typeof draft.contactRole)} options={contactRoleChoices(t)} testID="biz-contact-role" />
            <FieldError message={err('contactRole')} testID="biz-contact-role-error" />
            <Text variant="muted">{t('business.contactPhoneNote')}</Text>
          </>,
        ),
    },
    {
      key: 'business',
      title: t('wizbiz.t2'),
      fields: ['boardName', 'businessType', 'legalName'],
      render: () =>
        body(
          ['boardName', 'businessType', 'legalName'],
          <>
            <StepHeading title={t('wizbiz.bizQ')} />
            <TileGrid
              values={draft.businessType ? [draft.businessType] : []}
              onChange={(v) => set('businessType', (v[0] ?? '') as typeof draft.businessType)}
              max={1}
              options={businessTypeChoices(t).map((c) => ({ value: c.value, label: c.label }))}
              testID="biz-type"
            />
            <FieldError message={err('businessType')} testID="biz-type-error" />
            {draft.businessType === 'other' ? (
              <TextField
                label={t('wizbiz.typeOtherLabel')}
                value={draft.businessTypeOther ?? ''}
                onChangeText={(v) => set('businessTypeOther', v.slice(0, BUSINESS_TYPE_OTHER_MAX))}
                error={err('businessTypeOther')}
                required
                testID="biz-type-other-name"
              />
            ) : null}
            <TextField label={t('business.boardName')} value={draft.boardName} onChangeText={(v) => set('boardName', v)} error={err('boardName')} required testID="biz-board-name" />
            {legalOpen ? (
              <TextField label={t('business.legalName')} value={draft.legalName} onChangeText={(v) => set('legalName', v)} hint={t('business.legalNameHint')} testID="biz-legal-name" />
            ) : (
              <Text style={styles.link} accessibilityRole="button" onPress={() => setShowLegal(true)} testID="biz-legal-show">
                {t('wizbiz.legalDiff')}
              </Text>
            )}
          </>,
        ),
    },
    {
      key: 'size',
      title: t('wizbiz.t3'),
      fields: ['employeeBand', 'yearsBand'],
      render: () =>
        body(
          ['employeeBand', 'yearsBand'],
          <>
            <StepHeading title={t('wizbiz.sizeQ')} />
            <SectionLabel>{t('business.employeesNow')}</SectionLabel>
            <ChoicePills
              values={draft.employeeBand ? [draft.employeeBand] : []}
              onChange={(v) => set('employeeBand', (v[0] ?? '') as typeof draft.employeeBand)}
              options={(['1-5', '6-20', '21-50', '51-200', '200+'] as const).map((v) => ({ value: v, label: t('business.peopleBand', { band: v }) }))}
              testID="biz-employees"
            />
            <FieldError message={err('employeeBand')} testID="biz-employees-error" />
            <SectionLabel>{t('business.yearsRunning')}</SectionLabel>
            <ChoicePills
              values={draft.yearsBand ? [draft.yearsBand] : []}
              onChange={(v) => set('yearsBand', (v[0] ?? '') as typeof draft.yearsBand)}
              options={(['under_1', '1_3', '3_10', '10_plus'] as const).map((v) => ({ value: v, label: t(`yearsBand.${v}`) }))}
              testID="biz-years"
            />
            <View style={styles.pair}>
              <View style={styles.flex}>
                <TimeField label={t('business.openingTime')} value={draft.openingTime} onChange={(v) => set('openingTime', v)} from="05:00" to="12:00" step={30} testID="biz-opens" />
              </View>
              <View style={styles.flex}>
                <TimeField label={t('business.closingTime')} value={draft.closingTime} onChange={(v) => set('closingTime', v)} from="12:00" to="23:30" step={30} testID="biz-closes" />
              </View>
            </View>
          </>,
        ),
    },
    {
      key: 'where',
      title: t('wizbiz.t4'),
      fields: ['street', 'area', 'pincode'],
      render: () =>
        body(
          ['street', 'area', 'pincode'],
          <>
            <StepHeading title={t('wizbiz.whereQ')} subtitle={t('wizbiz.whereSub')} />
            <PinField
              label={t('business.shopPin')}
              value={draft.pin}
              onChange={(v, found) => {
                if (!v) return set('pin', v);
                // 1 Dec: Locate me also fills the area and pin code (the person can still change them).
                const place = areaFromLocation(areas, v, found?.postalCode);
                setDraft((d) => ({ ...d, pin: v, area: place.area ?? d.area, pincode: place.pincode ?? d.pincode }));
              }}
              testID="biz-pin"
            />
            <Text variant="muted" align="center">{t('wizbiz.orType')}</Text>
            <TextField label={t('business.shopNumber')} value={draft.shopNumber} onChangeText={(v) => set('shopNumber', v)} testID="biz-shop-no" />
            <TextField label={t('business.street')} value={draft.street} onChangeText={(v) => set('street', v)} error={err('street')} required testID="biz-street" />
            <TextField label={t('business.landmark')} value={draft.landmark} onChangeText={(v) => set('landmark', v)} testID="biz-landmark" />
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
              testID="biz-area"
            />
            <TextField label={t('form.pincode')} value={draft.pincode} onChangeText={(v) => set('pincode', v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" error={err('pincode')} required testID="biz-pincode" />
          </>,
        ),
    },
    {
      key: 'staff',
      title: t('wizbiz.t5'),
      fields: ['staff'],
      render: () =>
        body(
          ['staff'],
          <>
            <StepHeading title={t('wizbiz.staffQ')} subtitle={t('wizbiz.staffSub')} />
            <TileGrid
              values={pickedTrades}
              onChange={pickTrades}
              options={[...trades.map((tr) => ({ value: tr.name, label: tr.name })), { value: OTHER_STAFF_TRADE, label: t('wizbiz.tradeOther') }]}
              testID="biz-staff-tiles"
            />
            {errors.staff || Object.keys(errors).some((k) => k.startsWith('staffTrade')) ? <FieldError message={t('wizbiz.pickJob')} testID="biz-staff-error" /> : null}
            {draft.staffNeeded.map((row, i) =>
              row.trade ? (
                <StaffRoleCard
                  key={row.trade}
                  row={row}
                  index={i}
                  trade={trades.find((tr) => tr.name === row.trade)}
                  today={today}
                  err={err}
                  onChange={(patch) => setRow(i, patch)}
                  onRemove={() => setDraft((d) => ({ ...d, staffNeeded: d.staffNeeded.filter((_, j) => j !== i) }))}
                />
              ) : null,
            )}
            <Text variant="muted">{t('business.staffNote')}</Text>
          </>,
        ),
    },
    {
      key: 'papers',
      title: t('wizbiz.t6'),
      fields: ['gstin', 'billingEmail'],
      skippable: true,
      render: () =>
        body(
          ['gstin', 'billingEmail'],
          <>
            <StepHeading title={t('wizbiz.papersQ')} subtitle={t('wizbiz.papersSub')} />
            <Checkbox label={t('business.noDocuments')} checked={draft.noDocuments} onChange={(v) => set('noDocuments', v)} testID="biz-no-docs" />
            {docsOn ? (
              <>
                <TextField label={t('business.gstin')} value={draft.gstin} onChangeText={(v) => set('gstin', v.toUpperCase().slice(0, 15))} autoCapitalize="characters" error={err('gstin')} testID="biz-gstin" />
                <TextField label={t('business.fssai')} value={draft.fssai} onChangeText={(v) => set('fssai', v.replace(/\D/g, '').slice(0, 14))} keyboardType="number-pad" testID="biz-fssai" />
                <TextField label={t('business.shopEstablishment')} value={draft.shopEstablishment} onChangeText={(v) => set('shopEstablishment', v)} testID="biz-se" />
                <TextField label={t('business.udyam')} value={draft.udyamOrTradeLicence} onChangeText={(v) => set('udyamOrTradeLicence', v)} testID="biz-udyam" />
                <TextField label={t('business.pan')} value={draft.pan} onChangeText={(v) => set('pan', v.toUpperCase().slice(0, 10))} autoCapitalize="characters" testID="biz-pan" />
              </>
            ) : null}
            <SectionLabel>{t('business.sectionBilling')}</SectionLabel>
            <TextField
              label={t('business.billingEmail')}
              value={draft.billingEmail}
              onChangeText={(v) => set('billingEmail', v.trim())}
              keyboardType="email-address"
              autoCapitalize="none"
              hint={t('business.billingEmailHint')}
              error={err('billingEmail')}
              testID="biz-email"
            />
          </>,
        ),
    },
    {
      key: 'check',
      title: t('wizbiz.t7'),
      fields: [],
      render: () => (
        <>
          <StepHeading title={t('wizbiz.checkQ')} subtitle={t('wizbiz.checkSub')} />
          <View style={styles.summary} testID="biz-summary">
            {summary.map((row, n) => (
              <View key={row.key} style={[styles.sumRow, n > 0 && styles.sumDivider]} testID={`biz-check-${row.key}`}>
                <View style={styles.flex}>
                  <Text variant="label">{row.label}</Text>
                  <Text variant="bodyStrong">{row.value || '–'}</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={t('wizbiz.change', { what: row.label })} onPress={() => setIndex(row.step)} style={styles.pencil} testID={`biz-check-edit-${row.key}`}>
                  <Icon name="pencil" size={18} color={colors.blue} />
                </Pressable>
              </View>
            ))}
          </View>
          <SectionLabel>{t('form.heardFrom')}</SectionLabel>
          <ChoicePills values={[draft.heardFrom]} onChange={(v) => set('heardFrom', (v[0] ?? draft.heardFrom) as typeof draft.heardFrom)} options={heardFromChoices(t)} testID="biz-heard" />
          <View style={styles.next}>
            <Text variant="bodyStrong">{t('wizbiz.next')}</Text>
            <Text variant="muted">{t('business.howItWorks')}</Text>
          </View>
          {/* 2 Dec: no "book a visit" section. Since rev 211 (25 Nov) a shop is checked automatically after
              signing (or by a Team Lead's call); only households wait for a visit, and households do not
              register in the app. visitDate/visitTime stay empty, so no visit is requested. */}
        </>
      ),
    },
  ];

  return (
    <Wizard
      title={t('business.title')}
      steps={steps}
      index={index}
      onIndex={setIndex}
      validate={() => validateBusiness(draft)}
      onTry={() => setTried((x) => (index === steps.length - 1 ? steps.map((_, n) => n) : x.includes(index) ? x : [...x, index]))}
      onFinish={review}
      finishLabel={t('business.save')}
      onExit={() => router.back()}
      top={fromKind ? <Banner tone="ok" message={t('back.prefilled', { kind: t(`back.kind.${fromKind}`) })} testID="biz-prefilled" /> : undefined}
      testID="biz-form"
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pair: { flexDirection: 'row', gap: 10 },
  link: { color: colors.blue, fontFamily: fonts.body600, fontSize: 14, paddingVertical: 8 },
  summary: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingHorizontal: 14, borderWidth: 1, borderColor: colors.border },
  sumRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  sumDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  pencil: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blue100 },
  next: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 6, borderWidth: 1, borderColor: colors.border },
});

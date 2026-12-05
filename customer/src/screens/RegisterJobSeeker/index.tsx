import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { queryKeys } from '@/api/queryClient';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Button, Card, ErrorState, LoadingState, Screen, Text, TextField } from '@/components';
import { ChipPicker, DateField, MoneyField, NumberField, PinField, RadioGroup, Segmented, SelectField, addDays, todayKeyIst, type Choice } from '@/components/form';
import { useI18n } from '@/i18n';
import { goOnAfterRegister } from '../shared/afterRegister';
import { MESSAGE_LANGUAGE } from '@/api/types';
import { areaFromLocation } from '@/lib/areaFromLocation';
import { colors } from '@/theme';
import { clearDraft, useDraft } from '@/lib/drafts';
import { rupees } from '@/lib/money';
import { RegisterOtpStep } from '../shared/RegisterOtpStep';
import { heardFromChoices, shiftChoices, spokenLanguageChoices } from '../shared/choices';
import { MAX_TRADES, OTHER_TRADE, checkAge, emptyJobSeeker, salaryHint, toJobSeekerForm, validateJobSeeker, type JobSeekerErrors } from './form';
import { fill, usePrefill } from '@/lib/prefill';

/**
 * Job seeker registration, native (proposal 2.1, steps 3 and 4): date of
 * birth first — under 18 stops here — then the same fields as the agent's
 * form, saved on the phone as they type. After saving, consent, selfie, ID
 * check and the ₹499 payment open in the secure sheet; after saving, Home offers them (1 Dec).
 */
export default function RegisterJobSeeker() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { refreshAccount, setActiveProfileId } = useAuth();
  const [draft, setDraft, ready] = useDraft('job_seeker', emptyJobSeeker(MESSAGE_LANGUAGE));
  // 2 Dec: "Welcome back" — start from my own details on another profile (?from=…).
  const fromKind = usePrefill(ready, setDraft, (d, x) => ({
    ...d,
    fullName: fill(d.fullName, x.name),
    area: fill(d.area, x.area),
    pincode: fill(d.pincode, x.pincode),
    pin: d.pin ?? (x.latitude !== null && x.longitude !== null ? { latitude: x.latitude, longitude: x.longitude } : null),
  }));
  const [ageProblem, setAgeProblem] = useState<'missing' | 'under18' | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<'form' | 'otp'>('form');
  const [ageError, setAgeError] = useState<string | null>(null);
  const options = useQuery({ queryKey: queryKeys.formOptions, queryFn: () => api.formOptions(), staleTime: 60 * 60_000 });
  const today = todayKeyIst();
  const set = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) => setDraft((d) => ({ ...d, [key]: value }));
  // 2 Dec: once Save has been tried, each red message goes away as soon as its field is filled in
  // (typed, picked or filled by Locate me), and only the ones still wrong stay.
  const [tried, setTried] = useState(false);
  const errors: JobSeekerErrors = tried ? validateJobSeeker(draft) : {};
  const err = (key: string) => (errors[key] ? t(errors[key]!) : null);

  const header = <AppHeader title={t('jobSeeker.title')} onBack={() => router.back()} />;


  if (!ready) {
    return (
      <View style={styles.flex}>
        {header}
        <LoadingState />
      </View>
    );
  }

  // ---- Step 1: age, before anything else
  if (!draft.ageConfirmed) {
    return (
      <View style={styles.flex} testID="js-age">
        {header}
        <Screen>
          <Card title={t('jobSeeker.stepAge')} accent="gold">
            <View style={styles.gap}>
              <DateField
                label={t('jobSeeker.dob')}
                value={draft.dateOfBirth}
                onChange={(v) => {
                  set('dateOfBirth', v);
                  setAgeProblem(null);
                }}
                yearFirst
                max={today}
                min="1946-01-01"
                required
                testID="js-dob"
              />
              {ageProblem === 'under18' ? (
                <Banner tone="warn" title={t('jobSeeker.under18Title')} message={t('jobSeeker.under18')} testID="js-under18" />
              ) : null}
              {ageProblem === 'missing' ? <Banner tone="error" message={t('jobSeeker.dobMissing')} /> : null}
              {ageError ? <Banner tone="error" message={ageError} /> : null}
              <Button
                label={t('common.continue')}
                disabled={ageProblem === 'under18'}
                loading={busy}
                onPress={async () => {
                  let check = checkAge(draft.dateOfBirth, today);
                  setAgeError(null);
                  if (check === 'ok') {
                    // The server checks too (POST /me/register/age-check; nothing is stored).
                    setBusy(true);
                    try {
                      if (!(await api.ageCheck(draft.dateOfBirth)).adult) check = 'under18';
                    } catch (e) {
                      setAgeError(errorText(t, e));
                      return;
                    } finally {
                      setBusy(false);
                    }
                  }
                  if (check === 'ok') set('ageConfirmed', true);
                  else {
                    setAgeProblem(check);
                    // Nothing about a minor is kept on the phone.
                    if (check === 'under18') setDraft(emptyJobSeeker(MESSAGE_LANGUAGE));
                  }
                }}
                testID="js-age-continue"
              />
            </View>
          </Card>
        </Screen>
      </View>
    );
  }

  if (options.isLoading) {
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
  const tradeChoices: Choice[] = [...trades.map((tr) => ({ value: tr.name, label: tr.name })), { value: OTHER_TRADE, label: t('form.otherTrade') }];
  const areaChoices: Choice[] = areas.map((a) => ({ value: a.name, label: a.name }));
  const firstTrade = trades.find((tr) => tr.name === draft.trades[0]?.trade);
  const hint = salaryHint(firstTrade, draft);

  const review = () => {
    setTried(true);
    const found = validateJobSeeker(draft);
    if (Object.keys(found).length === 0) setStep('otp');
  };

  if (step === 'otp') {
    return (
      <View style={styles.flex}>
        {header}
        <Screen>
          <RegisterOtpStep
            testID="js-register"
            onBack={() => setStep('form')}
            submit={async (otp) => {
              const result = await api.registerJobSeeker(toJobSeekerForm(draft, areas), otp);
              await clearDraft('job_seeker');
              // 1 Dec (Agastya): straight into the app; Home shows what is left to do (verify, pay, agreement).
              await goOnAfterRegister(result, 'registration', refreshAccount, setActiveProfileId);
            }}
          />
        </Screen>
      </View>
    );
  }

  return (
    <View style={styles.flex} testID="js-form">
      {header}
      <Screen>
        {fromKind ? <Banner tone="ok" message={t('back.prefilled', { kind: t(`back.kind.${fromKind}`) })} testID="js-prefilled" /> : null}
        <Text variant="muted">{t('form.autosaved')}</Text>

        <Card title={t('jobSeeker.sectionYou')} accent="royal">
          <View style={styles.gap}>
            <TextField label={t('jobSeeker.fullName')} hint={t('jobSeeker.fullNameHint')} value={draft.fullName} onChangeText={(v) => set('fullName', v)} required error={err('fullName')} autoComplete="name" testID="js-name" />
            <RadioGroup
              label={t('jobSeeker.gender')}
              value={draft.gender || null}
              onChange={(v) => set('gender', v)}
              options={(['male', 'female', 'other'] as const).map((v) => ({ value: v, label: t(`gender.${v}`) }))}
              testID="js-gender"
            />
            {errors.gender ? <Text variant="small" style={styles.errorText} testID="js-gender-error">{t(errors.gender)}</Text> : null}
            <Text variant="muted">{t('jobSeeker.genderWhy')}</Text>
            <ChipPicker
              label={t('jobSeeker.languagesSpoken')}
              values={draft.languagesSpoken}
              choices={spokenLanguageChoices(t)}
              onChange={(v) => set('languagesSpoken', v)}
              addLabel={t('form.addChip')}
              required
              error={err('languagesSpoken')}
              testID="js-languages"
            />
          </View>
        </Card>

        <Card title={t('jobSeeker.sectionWhere')} accent="cyan">
          <View style={styles.gap}>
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
              testID="js-area"
            />
            <TextField
              label={t('form.pincode')}
              value={draft.pincode}
              onChangeText={(v) => set('pincode', v.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              error={err('pincode')}
              testID="js-pincode"
            />
            <PinField label={t('jobSeeker.homePin')} value={draft.pin} onChange={(v, found) => {
                if (!v) return set('pin', v);
                // 1 Dec: Locate me also fills the area and pin code (the person can still change them).
                const place = areaFromLocation(areas, v, found?.postalCode);
                setDraft((d) => ({ ...d, pin: v, area: place.area ?? d.area, pincode: place.pincode ?? d.pincode }));
              }} testID="js-pin" />
            <SelectField
              label={t('jobSeeker.travel')}
              value={draft.travelKm === null ? '' : String(draft.travelKm)}
              choices={['2', '5', '10', '15', '20', '30'].map((km) => ({ value: km, label: t('jobSeeker.km', { km }) }))}
              onChange={(v) => set('travelKm', Number(v))}
              required
              error={err('travelKm')}
              testID="js-travel"
            />
          </View>
        </Card>

        <Card title={t('jobSeeker.sectionWork')} accent="orange">
          <View style={styles.gap}>
            {draft.trades.map((row, i) => (
              <View key={i} style={styles.tradeRow}>
                <SelectField
                  label={i === 0 ? t('jobSeeker.trade') : t('jobSeeker.moreTrade')}
                  value={row.trade}
                  choices={tradeChoices}
                  onChange={(v) => setDraft((d) => ({ ...d, trades: d.trades.map((r, j) => (j === i ? { ...r, trade: v } : r)) }))}
                  required
                  error={err(`trade${i}`)}
                  testID={`js-trade-${i}`}
                />
                {row.trade === OTHER_TRADE ? (
                  <TextField
                    label={t('form.otherTradeName')}
                    value={row.otherName}
                    onChangeText={(v) => setDraft((d) => ({ ...d, trades: d.trades.map((r, j) => (j === i ? { ...r, otherName: v } : r)) }))}
                    error={err(`tradeOther${i}`)}
                    testID={`js-trade-other-${i}`}
                  />
                ) : null}
                <NumberField
                  label={t('jobSeeker.years')}
                  value={row.years}
                  onChange={(v) => setDraft((d) => ({ ...d, trades: d.trades.map((r, j) => (j === i ? { ...r, years: v } : r)) }))}
                  required
                  max={60}
                  error={err(`years${i}`)}
                  testID={`js-years-${i}`}
                />
                {i > 0 ? (
                  <Button
                    label={t('form.remove')}
                    variant="danger"
                    onPress={() => setDraft((d) => ({ ...d, trades: d.trades.filter((_, j) => j !== i) }))}
                    testID={`js-trade-remove-${i}`}
                  />
                ) : null}
              </View>
            ))}
            {draft.trades.length < MAX_TRADES ? (
              <Button
                label={t('jobSeeker.addTrade')}
                variant="secondary"
                onPress={() => setDraft((d) => ({ ...d, trades: [...d.trades, { trade: '', otherName: '', years: null }] }))}
                testID="js-trade-add"
              />
            ) : null}
            <DateField
              label={t('jobSeeker.availableFrom')}
              value={draft.availableFrom}
              onChange={(v) => set('availableFrom', v)}
              min={today}
              max={addDays(today, 180)}
              required
              error={err('availableFrom')}
              testID="js-available"
            />
            <SelectField label={t('form.shift')} value={draft.shift} choices={shiftChoices(t)} onChange={(v) => set('shift', v)} required error={err('shift')} testID="js-shift" />
            <SelectField
              label={t('jobSeeker.jobType')}
              value={draft.jobType}
              choices={(['full_time', 'part_time', 'live_in'] as const).map((v) => ({ value: v, label: t(`jobType.${v}`) }))}
              onChange={(v) => set('jobType', v)}
              required
              error={err('jobType')}
              testID="js-job-type"
            />
          </View>
        </Card>

        <Card title={t('jobSeeker.sectionPay')} accent="good">
          <View style={styles.gap}>
            <Segmented
              value={draft.salaryPeriod}
              options={[
                { value: 'monthly', label: t('form.perMonth') },
                { value: 'daily', label: t('form.perDay') },
              ]}
              onChange={(v) => set('salaryPeriod', v)}
              testID="js-period"
            />
            <MoneyField label={t('jobSeeker.salaryMin')} valuePaise={draft.salaryMinPaise} onChange={(v) => set('salaryMinPaise', v)} required error={err('salaryMin')} testID="js-salary-min" />
            <MoneyField label={t('jobSeeker.salaryMax')} valuePaise={draft.salaryMaxPaise} onChange={(v) => set('salaryMaxPaise', v)} required error={err('salaryMax')} testID="js-salary-max" />
            {hint ? (
              <Text variant="muted" testID="js-salary-hint">
                {t('jobSeeker.marketRange', { trade: firstTrade?.name ?? '', min: rupees(hint.minPaise), max: rupees(hint.maxPaise) })}
              </Text>
            ) : null}
            {hint?.aboveRange ? (
              <Banner tone="warn" message={t('jobSeeker.aboveRange', { max: rupees(hint.maxPaise) })} testID="js-salary-warning" />
            ) : null}
          </View>
        </Card>

        <Card title={t('jobSeeker.sectionLast')} accent="navy">
          <SelectField label={t('form.heardFrom')} value={draft.heardFrom} choices={heardFromChoices(t)} onChange={(v) => set('heardFrom', v)} required testID="js-heard" />
        </Card>

        {Object.keys(errors).length > 0 ? <Banner tone="error" message={t('form.fixMarked')} testID="js-errors" /> : null}
        <Button label={t('jobSeeker.save')} onPress={review} testID="js-submit" />
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 14 },
  tradeRow: { gap: 10, paddingBottom: 6 },
  errorText: { color: colors.tomato },
});

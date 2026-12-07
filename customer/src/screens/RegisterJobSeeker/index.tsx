import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { queryKeys } from '@/api/queryClient';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Card, ErrorState, Icon, LoadingState, Screen, Text, TextField } from '@/components';
import { DateField, MoneyField, PinField, Segmented, SelectField, addDays, formatDateKey, todayKeyIst, type Choice } from '@/components/form';
import { ChoiceCards, ChoicePills, SectionLabel, StepHeading, Stepper, TileGrid, Wizard, stepHasError, type Opt, type WizardStep } from '@/components/wizard';
import { useI18n } from '@/i18n';
import { goOnAfterRegister } from '../shared/afterRegister';
import { MESSAGE_LANGUAGE } from '@/api/types';
import { areaFromLocation } from '@/lib/areaFromLocation';
import { colors, radius } from '@/theme';
import { clearDraft, useDraft } from '@/lib/drafts';
import { rupees } from '@/lib/money';
import { ageOn } from '@/lib/validate';
import { RegisterOtpStep } from '../shared/RegisterOtpStep';
import { heardFromChoices, shiftChoices, spokenLanguageChoices } from '../shared/choices';
import { MAX_TRADES, OTHER_TRADE, checkAge, emptyJobSeeker, salaryHint, toJobSeekerForm, tradeEmoji, validateJobSeeker } from './form';
import { fill, usePrefill } from '@/lib/prefill';

/**
 * Job seeker registration, native (proposal 2.1, steps 3 and 4), one small step at a time
 * (owner, 7 Dec 2026): age first — under 18 stops here — then work, about you, languages, where
 * you live, when and how, salary, and a check. Saved on the phone as they go. After the check,
 * a code to his own number confirms it; consent, selfie, ID check and the ₹499 payment come
 * after saving, from Home (1 Dec).
 */
const STEP_KEYS = ['age', 'work', 'you', 'lang', 'where', 'when', 'pay', 'check'] as const;
const LAST = STEP_KEYS.length - 1;
const TRAVEL_KM = ['2', '5', '10', '15', '20', '30'];
const SHIFT_EMOJI: Record<string, string> = { day: '☀️', night: '🌙', rotational: '🔄' };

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
  // Which step he is on. Until he moves, a saved draft that already passed the age check starts on the work step.
  const [at, setAt] = useState<number | null>(null);
  const index = at ?? (draft.ageConfirmed ? 1 : 0);
  // He tapped a pencil on the check: after that step, Continue brings him straight back to the check.
  const [fromCheck, setFromCheck] = useState(false);
  // "Pick a date" is chosen on the start-date pills.
  const [whenPick, setWhenPick] = useState(false);
  const options = useQuery({ queryKey: queryKeys.formOptions, queryFn: () => api.formOptions(), staleTime: 60 * 60_000 });
  const today = todayKeyIst();
  const set = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) => setDraft((d) => ({ ...d, [key]: value }));
  // Red messages only on a step he has pressed Continue on, and each goes away as soon as its field is
  // filled in (typed, picked or filled by Locate me); only the ones still wrong stay.
  const [tried, setTried] = useState<string[]>([]);
  const markTried = (key: string) => setTried((list) => (list.includes(key) ? list : [...list, key]));
  const validate = (): Record<string, string | undefined> => ({ ...validateJobSeeker(draft), ...(draft.ageConfirmed ? {} : { age: 'form.required' }) });
  const found = tried.includes(STEP_KEYS[index] ?? '') ? validate() : {};
  const errors: Record<string, string | undefined> = found;
  const err = (key: string) => (errors[key] ? t(errors[key] as Parameters<typeof t>[0]) : null);

  const header = <AppHeader title={t('jobSeeker.title')} onBack={() => router.back()} />;

  if (!ready) {
    return (
      <View style={styles.flex}>
        {header}
        <LoadingState />
      </View>
    );
  }

  // The age check: on the phone first, then the server has the last word (nothing is stored).
  const confirmAge = async (): Promise<void> => {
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
    if (check === 'ok') {
      set('ageConfirmed', true);
      go(1);
    } else {
      setAgeProblem(check);
      // Nothing about a minor is kept on the phone.
      if (check === 'under18') setDraft(emptyJobSeeker(MESSAGE_LANGUAGE));
    }
  };

  const go = (target: number) => {
    let to = target;
    if (fromCheck && index < LAST && target === index + 1) to = LAST;
    if (fromCheck && (to === LAST || target < index)) setFromCheck(false);
    // Sent back from the check to a step with a problem: show what is wrong there.
    if (index === LAST && target < LAST) markTried(STEP_KEYS[target] ?? '');
    setAt(to);
  };
  const edit = (target: number) => {
    setFromCheck(true);
    setAt(target);
  };

  if (index > 0 && options.isLoading) {
    return (
      <View style={styles.flex}>
        {header}
        <LoadingState />
      </View>
    );
  }
  if (index > 0 && (options.isError || !options.data)) {
    return (
      <View style={styles.flex}>
        {header}
        <ErrorState error={options.error} onRetry={() => void options.refetch()} />
      </View>
    );
  }

  const areas = options.data?.areas ?? [];
  const trades = options.data?.trades ?? [];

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

  const areaChoices: Choice[] = areas.map((a) => ({ value: a.name, label: a.name }));
  const tradeOptions: Opt[] = [
    ...trades.map((tr) => ({ value: tr.name, label: tr.name, emoji: tradeEmoji(tr.name) })),
    { value: OTHER_TRADE, label: t('wizjs.somethingElse'), emoji: '➕' },
  ];
  const pickedTrades = draft.trades.map((r) => r.trade).filter(Boolean);
  const pickTrades = (values: string[]) =>
    setDraft((d) => {
      // New to the work is fine: a new pick starts at 0 years (the form's own rule for "years" is unchanged).
      const rows = values.map((v) => d.trades.find((r) => r.trade === v) ?? { trade: v, otherName: '', years: 0 });
      return { ...d, trades: rows.length > 0 ? rows : [{ trade: '', otherName: '', years: null }] };
    });
  const setRow = (i: number, patch: Partial<(typeof draft.trades)[number]>) =>
    setDraft((d) => ({ ...d, trades: d.trades.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const tradeName = (row: (typeof draft.trades)[number]) => (row.trade === OTHER_TRADE ? row.otherName.trim() || t('wizjs.somethingElse') : row.trade);

  const firstTrade = trades.find((tr) => tr.name === draft.trades[0]?.trade);
  const hint = salaryHint(firstTrade, draft);

  const tomorrow = addDays(today, 1);
  const nextWeek = addDays(today, 7);
  const preset = draft.availableFrom === today ? 'today' : draft.availableFrom === tomorrow ? 'tomorrow' : draft.availableFrom === nextWeek ? 'week' : null;
  const whenSelected = whenPick || (draft.availableFrom && !preset) ? 'pick' : preset;
  const whenOptions: Opt[] = [
    { value: 'today', label: t('wizjs.today') },
    { value: 'tomorrow', label: t('wizjs.tomorrow') },
    { value: 'week', label: t('wizjs.inAWeek') },
    { value: 'pick', label: t('form.pickDate'), emoji: '📅' },
  ];
  const pickWhen = (value: string) => {
    if (value === 'pick') return setWhenPick(true);
    setWhenPick(false);
    set('availableFrom', value === 'today' ? today : value === 'tomorrow' ? tomorrow : nextWeek);
  };
  const whenText = preset === 'today' ? t('wizjs.today') : preset === 'tomorrow' ? t('wizjs.tomorrow') : preset === 'week' ? t('wizjs.inAWeek') : formatDateKey(draft.availableFrom);

  const langChoices = spokenLanguageChoices(t);
  const age = draft.dateOfBirth && checkAge(draft.dateOfBirth, today) === 'ok' ? ageOn(draft.dateOfBirth, today) : null;
  const money = (paise: number | null) => rupees(paise ?? 0);

  const steps: WizardStep[] = [
    {
      key: 'age',
      title: t('wizjs.stepAge'),
      fields: ['age'],
      render: () => (
        <View style={styles.step} testID="js-age">
          <StepHeading title={t('wizjs.qAge')} subtitle={t('wizjs.qAgeSub')} />
          <DateField
            label={t('jobSeeker.dob')}
            value={draft.dateOfBirth}
            onChange={(v) => {
              // A new date has to pass the check again.
              setDraft((d) => ({ ...d, dateOfBirth: v, ageConfirmed: d.ageConfirmed && d.dateOfBirth === v }));
              setAgeProblem(null);
            }}
            yearFirst
            max={today}
            min="1946-01-01"
            required
            testID="js-dob"
          />
          {age !== null && !ageProblem ? <Banner tone="ok" message={t('wizjs.ageOk', { age })} testID="js-age-ok" /> : null}
          {ageProblem === 'under18' ? <Banner tone="warn" title={t('jobSeeker.under18Title')} message={t('jobSeeker.under18')} testID="js-under18" /> : null}
          {ageProblem === 'missing' ? <Banner tone="error" message={t('jobSeeker.dobMissing')} /> : null}
          {ageError ? <Banner tone="error" message={ageError} /> : null}
          <Text variant="muted">{t('wizjs.sameAsAadhaar')}</Text>
        </View>
      ),
    },
    {
      key: 'work',
      title: t('wizjs.stepWork'),
      fields: ['trade', 'years'],
      render: () => (
        <View style={styles.step} testID="js-form">
          <StepHeading title={t('wizjs.qWork')} subtitle={t('wizjs.qWorkSub', { max: MAX_TRADES })} />
          <TileGrid values={pickedTrades} onChange={pickTrades} options={tradeOptions} max={MAX_TRADES} testID="js-trade" />
          {errors.trade0 ? (
            <Text variant="small" style={styles.errorText} accessibilityRole="alert" testID="js-trade-error">
              {t('wizjs.pickWork')}
            </Text>
          ) : null}
          {draft.trades.map((row, i) =>
            row.trade === OTHER_TRADE ? (
              <TextField
                key={`other${i}`}
                label={t('form.otherTradeName')}
                value={row.otherName}
                onChangeText={(v) => setRow(i, { otherName: v })}
                error={err(`tradeOther${i}`)}
                testID={`js-trade-other-${i}`}
              />
            ) : null,
          )}
          {pickedTrades.length > 0 ? (
            <>
              <SectionLabel>{t('wizjs.yearsEach')}</SectionLabel>
              {draft.trades.map((row, i) =>
                row.trade ? (
                  <View key={`years${i}`} style={styles.tight}>
                    <Stepper label={tradeName(row)} value={row.years} onChange={(v) => setRow(i, { years: v })} min={0} max={50} unit={t('wizjs.yearsUnit')} testID={`js-years-${i}`} />
                    {errors[`years${i}`] ? <Text variant="small" style={styles.errorText}>{t(errors[`years${i}`] as Parameters<typeof t>[0])}</Text> : null}
                  </View>
                ) : null,
              )}
              <Text variant="muted">{t('wizjs.newToWork')}</Text>
            </>
          ) : null}
        </View>
      ),
    },
    {
      key: 'you',
      title: t('jobSeeker.sectionYou'),
      fields: ['fullName', 'gender'],
      render: () => (
        <View style={styles.step} testID="js-form">
          <StepHeading title={t('wizjs.qName')} subtitle={t('jobSeeker.fullNameHint')} />
          <TextField label={t('jobSeeker.fullName')} value={draft.fullName} onChangeText={(v) => set('fullName', v)} required error={err('fullName')} autoComplete="name" testID="js-name" />
          <SectionLabel>{t('jobSeeker.gender')}</SectionLabel>
          <ChoiceCards
            value={draft.gender || null}
            onChange={(v) => set('gender', v as typeof draft.gender)}
            options={(['male', 'female', 'other'] as const).map((v) => ({ value: v, label: t(`gender.${v}`) }))}
            testID="js-gender"
          />
          {errors.gender ? <Text variant="small" style={styles.errorText} testID="js-gender-error">{t(errors.gender as Parameters<typeof t>[0])}</Text> : null}
          <Text variant="muted">{t('jobSeeker.genderWhy')}</Text>
        </View>
      ),
    },
    {
      key: 'lang',
      title: t('wizjs.stepLang'),
      fields: ['languagesSpoken'],
      render: () => (
        <View style={styles.step} testID="js-form">
          <StepHeading title={t('wizjs.qLang')} subtitle={t('wizjs.qLangSub')} />
          <ChoicePills multi values={draft.languagesSpoken} onChange={(v) => set('languagesSpoken', v)} options={langChoices} testID="js-languages" />
          {errors.languagesSpoken ? (
            <Text variant="small" style={styles.errorText} accessibilityRole="alert" testID="js-languages-error">
              {t('wizjs.pickLang')}
            </Text>
          ) : null}
          {draft.languagesSpoken.length > 0 ? <Text variant="muted">{t('wizjs.picked', { n: draft.languagesSpoken.length })}</Text> : null}
        </View>
      ),
    },
    {
      key: 'where',
      title: t('jobSeeker.sectionWhere'),
      fields: ['area', 'pincode', 'travelKm'],
      render: () => (
        <View style={styles.step} testID="js-form">
          <StepHeading title={t('wizjs.qWhere')} subtitle={t('wizjs.qWhereSub')} />
          <PinField
            label={t('jobSeeker.homePin')}
            value={draft.pin}
            onChange={(v, place) => {
              if (!v) return set('pin', v);
              // 1 Dec: Locate me also fills the area and pin code (the person can still change them).
              const where = areaFromLocation(areas, v, place?.postalCode);
              setDraft((d) => ({ ...d, pin: v, area: where.area ?? d.area, pincode: where.pincode ?? d.pincode }));
            }}
            testID="js-pin"
          />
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
          <SectionLabel>{t('jobSeeker.travel')}</SectionLabel>
          <ChoicePills
            values={draft.travelKm === null ? [] : [String(draft.travelKm)]}
            onChange={(v) => set('travelKm', Number(v[0]))}
            options={TRAVEL_KM.map((km) => ({ value: km, label: t('jobSeeker.km', { km }) }))}
            testID="js-travel"
          />
          {errors.travelKm ? <Text variant="small" style={styles.errorText} testID="js-travel-error">{t(errors.travelKm as Parameters<typeof t>[0])}</Text> : null}
        </View>
      ),
    },
    {
      key: 'when',
      title: t('wizjs.stepWhen'),
      fields: ['availableFrom', 'shift', 'jobType'],
      render: () => (
        <View style={styles.step} testID="js-form">
          <StepHeading title={t('wizjs.qWhen')} />
          <ChoicePills values={whenSelected ? [whenSelected] : []} onChange={(v) => pickWhen(v[0] ?? '')} options={whenOptions} testID="js-when" />
          {whenSelected === 'pick' ? (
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
          ) : draft.availableFrom ? (
            <Text variant="bodyStrong" testID="js-available-value">{`${whenText}, ${formatDateKey(draft.availableFrom)}`}</Text>
          ) : errors.availableFrom ? (
            <Text variant="small" style={styles.errorText} testID="js-available-error">{t(errors.availableFrom as Parameters<typeof t>[0])}</Text>
          ) : null}
          <SectionLabel>{t('wizjs.whichShift')}</SectionLabel>
          <ChoicePills
            values={draft.shift ? [draft.shift] : []}
            onChange={(v) => set('shift', v[0] as typeof draft.shift)}
            options={shiftChoices(t).map((c) => ({ value: c.value, label: c.label, emoji: SHIFT_EMOJI[c.value] }))}
            testID="js-shift"
          />
          {errors.shift ? <Text variant="small" style={styles.errorText} testID="js-shift-error">{t(errors.shift as Parameters<typeof t>[0])}</Text> : null}
          <SectionLabel>{t('wizjs.whatJob')}</SectionLabel>
          <ChoiceCards
            value={draft.jobType || null}
            onChange={(v) => set('jobType', v as typeof draft.jobType)}
            options={[
              { value: 'full_time', label: t('jobType.full_time'), hint: t('wizjs.fullTimeHint') },
              { value: 'part_time', label: t('jobType.part_time'), hint: t('wizjs.partTimeHint') },
              { value: 'live_in', label: t('jobType.live_in') },
            ]}
            testID="js-job-type"
          />
          {errors.jobType ? <Text variant="small" style={styles.errorText} testID="js-job-type-error">{t(errors.jobType as Parameters<typeof t>[0])}</Text> : null}
        </View>
      ),
    },
    {
      key: 'pay',
      title: t('wizjs.stepPay'),
      fields: ['salaryMin', 'salaryMax'],
      render: () => (
        <View style={styles.step} testID="js-form">
          <StepHeading title={t('wizjs.qPay')} />
          <Segmented
            value={draft.salaryPeriod}
            options={[
              { value: 'monthly', label: t('form.perMonth') },
              { value: 'daily', label: t('form.perDay') },
            ]}
            onChange={(v) => set('salaryPeriod', v)}
            testID="js-period"
          />
          {hint ? (
            <Banner tone="info" message={t('jobSeeker.marketRange', { trade: firstTrade?.name ?? '', min: rupees(hint.minPaise), max: rupees(hint.maxPaise) })} testID="js-salary-hint" />
          ) : null}
          <MoneyField label={t('jobSeeker.salaryMin')} valuePaise={draft.salaryMinPaise} onChange={(v) => set('salaryMinPaise', v)} required error={err('salaryMin')} testID="js-salary-min" />
          <MoneyField label={t('jobSeeker.salaryMax')} valuePaise={draft.salaryMaxPaise} onChange={(v) => set('salaryMaxPaise', v)} required error={err('salaryMax')} testID="js-salary-max" />
          {hint?.aboveRange ? <Banner tone="warn" message={t('jobSeeker.aboveRange', { max: rupees(hint.maxPaise) })} testID="js-salary-warning" /> : null}
        </View>
      ),
    },
    {
      key: 'check',
      title: t('wizjs.stepCheck'),
      fields: [],
      render: () => (
        <View style={styles.step} testID="js-form">
          <StepHeading title={t('wizjs.qCheck')} subtitle={t('wizjs.qCheckSub')} />
          <View style={styles.summary}>
            <SummaryRow label={t('jobSeeker.dob')} value={formatDateKey(draft.dateOfBirth)} onEdit={() => edit(0)} editLabel={t('wizjs.change', { what: t('jobSeeker.dob') })} testID="js-edit-age" />
            <SummaryRow
              label={t('wizjs.stepWork')}
              value={draft.trades
                .filter((r) => r.trade)
                .map((r) => t((r.years ?? 0) === 1 ? 'wizjs.tradeYear' : 'wizjs.tradeYears', { trade: tradeName(r), n: r.years ?? 0 }))
                .join(', ')}
              onEdit={() => edit(1)}
              editLabel={t('wizjs.change', { what: t('wizjs.stepWork') })}
              testID="js-edit-work"
            />
            <SummaryRow
              label={t('wizjs.rowYou')}
              value={[draft.fullName.trim(), draft.gender ? t(`gender.${draft.gender}`) : ''].filter(Boolean).join(' · ')}
              onEdit={() => edit(2)}
              editLabel={t('wizjs.change', { what: t('wizjs.rowYou') })}
              testID="js-edit-you"
            />
            <SummaryRow
              label={t('wizjs.stepLang')}
              value={draft.languagesSpoken.map((v) => langChoices.find((c) => c.value === v)?.label ?? v).join(', ')}
              onEdit={() => edit(3)}
              editLabel={t('wizjs.change', { what: t('wizjs.stepLang') })}
              testID="js-edit-lang"
            />
            <SummaryRow
              label={t('wizjs.rowWhere')}
              value={[draft.area, draft.pincode, draft.travelKm === null ? '' : t('jobSeeker.km', { km: draft.travelKm })].filter(Boolean).join(' · ')}
              onEdit={() => edit(4)}
              editLabel={t('wizjs.change', { what: t('wizjs.rowWhere') })}
              testID="js-edit-where"
            />
            <SummaryRow
              label={t('wizjs.rowWhen')}
              value={[draft.availableFrom ? whenText : '', draft.shift ? t(`shift.${draft.shift}`) : '', draft.jobType ? t(`jobType.${draft.jobType}`) : ''].filter(Boolean).join(' · ')}
              onEdit={() => edit(5)}
              editLabel={t('wizjs.change', { what: t('wizjs.rowWhen') })}
              testID="js-edit-when"
            />
            <SummaryRow
              label={t('wizjs.stepPay')}
              value={t(draft.salaryPeriod === 'daily' ? 'wizjs.salaryDay' : 'wizjs.salaryMonth', { min: money(draft.salaryMinPaise), max: money(draft.salaryMaxPaise) })}
              onEdit={() => edit(6)}
              editLabel={t('wizjs.change', { what: t('wizjs.stepPay') })}
              testID="js-edit-pay"
              last
            />
          </View>
          <SectionLabel>{t('form.heardFrom')}</SectionLabel>
          <ChoicePills values={[draft.heardFrom]} onChange={(v) => set('heardFrom', v[0] as typeof draft.heardFrom)} options={heardFromChoices(t)} testID="js-heard" />
          <Card title={t('wizjs.whatNext')} accent="navy">
            <Text variant="small">{t('jobSeeker.nextSteps')}</Text>
          </Card>
        </View>
      ),
    },
  ];

  const current = steps[index] ?? steps[0]!;
  const top =
    (stepHasError(current, errors) ? <Banner tone="error" message={t('form.fixMarked')} testID="js-errors" /> : null) ||
    (fromKind && (index === 2 || index === 4) ? <Banner tone="ok" message={t('back.prefilled', { kind: t(`back.kind.${fromKind}`) })} testID="js-prefilled" /> : null);

  return (
    <Wizard
      title={t('jobSeeker.title')}
      steps={steps}
      index={index}
      onIndex={go}
      validate={validate}
      onTry={() => {
        markTried(STEP_KEYS[index] ?? '');
        if (index === 0 && !draft.ageConfirmed && !busy) void confirmAge();
      }}
      onFinish={() => setStep('otp')}
      finishLabel={t('jobSeeker.save')}
      onExit={() => router.back()}
      busy={busy}
      top={top}
      testID="js-wizard"
    />
  );
}

/** One line of the check: what he told us, and a pencil that jumps back to that step. */
function SummaryRow({ label, value, onEdit, editLabel, testID, last }: { label: string; value: string; onEdit: () => void; editLabel: string; testID: string; last?: boolean }) {
  return (
    <View style={[styles.row, !last && styles.rowLine]} testID={`${testID}-row`}>
      <View style={styles.flex}>
        <Text variant="tiny">{label}</Text>
        <Text variant="bodyStrong" testID={`${testID}-value`}>{value}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={editLabel} onPress={onEdit} style={styles.pencil} hitSlop={6} testID={testID}>
        <Icon name="pencil" size={18} color={colors.blue} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  step: { gap: 14 },
  tight: { gap: 4 },
  errorText: { color: colors.tomato },
  summary: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  rowLine: { borderBottomWidth: 1, borderBottomColor: colors.border },
  pencil: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blue100 },
});

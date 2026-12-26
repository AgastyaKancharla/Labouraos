import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { MESSAGE_LANGUAGE, PIN_PROOF, type JobSeekerForm, type RegisterResult, type SalaryPeriod, type Shift } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { todayKeyIst } from '@/components/form';
import { readPin } from '@/device/location';
import { useI18n } from '@/i18n';
import { areaFromLocation } from '@/lib/areaFromLocation';
import { clearDraft, useDraft } from '@/lib/drafts';
import { rupees } from '@/lib/money';
import { MAX_TRADES, checkAge, emptyJobSeeker, salaryHint, toJobSeekerForm, type JobSeekerDraft, type TradeRow } from '@/screens/RegisterJobSeeker/form';
import { callUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { LegalBox } from '@/verify/LegalBox';
import { openWithoutCode, PAGE_PASS_REQUEST_ID, tokenFromLink } from '@/verify/stepsApi';
import { useStepsApi } from '@/verify/StepsApiProvider';
import { ALL_WORK } from '../data/lists';
import { t2, t2Join } from '../i18n';
import { permissionReading } from '../i18n/reading';
import { rich } from '../i18n/rich';
import { useNav } from '../nav';
import { Btn, C, Card, Chip, Col, Grid, Header, Icon, Input, Note, NOTE_FG, Row, Screen, Seg, Select, Stepper, Tick, TickMissing, Txt, ic } from '../ui';
import { AskForCall, RegisteredBefore } from './accountParts';
import { ALL_PICTURE, AreaRing, PictureTile, SalaryCard, SearchField, SeekerIdCard, WORK_PICTURES, pictured, type SeekerCard } from './designForms';
import {
  MONTHS,
  STARTS,
  STEP,
  TRAVEL_KM,
  addOwnTrade,
  dobKey,
  dobParts,
  dobUsable,
  firstProblem,
  isStartChoice,
  jobSeekerProfile,
  pickedTrades,
  plainError,
  registerProblem,
  startChoiceOf,
  startDate,
  stepProblem,
  toggleTrade,
  tradeLabel,
  tradeRows,
} from './jobSeekerForm';
import { HOME_SCREEN } from './liveScreens';
import { useMeetingsOn } from './payParts';

/**
 * Job seeker sign-up, connected (the remade J1Register on Laboura's real server). It starts empty and
 * keeps the remade order: date of birth, work, years, where you stay, how far you can go, salary, when
 * and what kind of job, name and gender, languages, permission. The answers are kept in the old form's
 * draft (`JobSeekerDraft`, saved on the phone) and sent by the old `toJobSeekerForm`, so the server gets
 * exactly what the old app sends. Nothing is sent before the last button, except the date of birth for
 * the age check (the server stores nothing for it).
 *
 * Left out on purpose: the other places to work (the server's sign-up does not take them) and how many jobs there are for
 * an answer (the server tells nobody before the sign-up). The closing page is the person's own Laboura ID, and its first
 * button goes straight into the app. The last step is the real permission: the server's own terms and its own list of ticks. It is
 * saved right after the record is made, on the person's own link, so nobody ticks the same things twice. When the
 * terms cannot be loaded, or the server wants a code for that link, the ticks are only the go-ahead to send the
 * form, and the permission stays to do on the home screen; the screen then says so.
 */

const TITLES = ['How old are you?', 'What work do you do?', 'Your experience', 'Where do you stay?', 'How far can you go?', 'Salary you want', 'When can you work?', 'About you', 'Languages you speak', 'Your permission', 'Welcome'] as const;

const DISTANCES = TRAVEL_KM.map((km) => `${km} km`);
const PAY_PERIODS: readonly (readonly [label: string, value: SalaryPeriod])[] = [
  ['Each month', 'monthly'],
  ['Each day', 'daily'],
];
const SHIFTS: readonly (readonly [label: string, value: Shift])[] = [
  ['Day', 'day'],
  ['Night', 'night'],
  ['Any shift', 'any'],
];
const JOB_TYPES: readonly (readonly [label: string, sub: string, value: JobSeekerForm['jobType']])[] = [
  ['Full time', 'Work every day, go home after work', 'full_time'],
  ['Part time', 'A few hours a day, or some days a week', 'part_time'],
  ['Stay at the workplace', 'The workplace gives you a room. You live there.', 'live_in'],
];
const GENDERS: readonly (readonly [label: string, value: JobSeekerForm['gender']])[] = [
  ['Male', 'male'],
  ['Female', 'female'],
  ['Other', 'other'],
];
/** The English names the server keeps (the old form's list). */
const LANGUAGES = ['Kannada', 'Hindi', 'English', 'Tamil', 'Telugu', 'Urdu', 'Malayalam', 'Marathi', 'Bengali', 'Odia'] as const;

/** What the person agrees to before anything is sent when the server's terms cannot be loaded. All are needed. */
const PERMISSIONS = [
  'I agree that Laboura may use the details I gave here (name, mobile number, date of birth, gender, work, experience, area, salary, languages) to find me a job.',
  'I agree that Laboura may call me and send me WhatsApp messages about jobs and interviews.',
  'I know that my calls with Laboura may be recorded, for safety and to settle complaints.',
] as const;

const LOCATE_ICON = 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v4M12 18v4M2 12h4M18 12h4';
const LAST_STEP = STEP.done;

/** Other words people use for a work (the design's list), so "chef" finds the server's "Cook". */
const ALSO_CALLED: ReadonlyMap<string, string> = new Map(ALL_WORK.flatMap(([, entries]) => entries.map(([name, aka]) => [name.toLowerCase(), aka] as const)));

const labelOf = <V extends string>(pairs: readonly (readonly [string, V])[], value: string): string => pairs.find(([, v]) => v === value)?.[0] ?? '';
const valueOf = <V extends string>(pairs: readonly (readonly [string, V])[], label: string): V | undefined => pairs.find(([l]) => l === label)?.[1];

export default function LiveJ1Register() {
  // The old form's own draft: the same shape and the same place on the phone.
  const [draft, setDraft, ready] = useDraft<JobSeekerDraft>('job_seeker', emptyJobSeeker(MESSAGE_LANGUAGE));
  if (!ready) {
    return (
      <Screen testID="j1-live-loading" header={<Header title="Job seeker sign-up" />}>
        <Txt v="note">Loading…</Txt>
      </Screen>
    );
  }
  return <SignUp draft={draft} setDraft={setDraft} />;
}

interface StepNote {
  step: number;
  text: string;
  /** A sign-up the server refused (red), not an answer still missing (amber). */
  refused?: boolean;
  /** The number is already with the team: show Laboura's phone number. */
  call?: boolean;
}

function SignUp({ draft, setDraft }: { draft: JobSeekerDraft; setDraft: Dispatch<SetStateAction<JobSeekerDraft>> }) {
  const nav = useNav();
  const meetings = useMeetingsOn();
  const { t, language } = useI18n();
  const api = useCustomerApi();
  const { account, refreshAccount, setActiveProfileId } = useAuth();
  const support = useSupport();
  const options = useQuery({ queryKey: queryKeys.formOptions, queryFn: () => api.formOptions(), staleTime: 60 * 60_000 });
  const steps = useStepsApi();
  const terms = useQuery({ queryKey: ['verify', 'legal', 'job_seeker_terms', language], queryFn: () => steps.legalDocument('job_seeker_terms', language), staleTime: 10 * 60_000 });
  const today = todayKeyIst();

  // A saved draft that already passed the age check starts on the work step, as in the old form.
  const [step, setStep] = useState<number>(() => (draft.ageConfirmed && draft.dateOfBirth ? STEP.work : STEP.age));
  const [dob, setDob] = useState(() => dobParts(draft.dateOfBirth));
  const [monthOpen, setMonthOpen] = useState(false);
  const [under, setUnder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [english, setEnglish] = useState(false);
  const [q, setQ] = useState('');
  const [allWork, setAllWork] = useState(false);
  const [qa, setQa] = useState('');
  const [locating, setLocating] = useState(false);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [tried, setTried] = useState(false);
  const [note, setNote] = useState<StepNote | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<{ card: SeekerCard; permission: boolean } | null>(null);

  // Someone who already has a job seeker profile has nothing to fill in here: home. (Not after this
  // form was sent: then the "You are in" step is shown first.)
  const sent = useRef(false);
  const hasProfile = jobSeekerProfile(account, null) !== null;
  useEffect(() => {
    if (hasProfile && !sent.current) nav.replace(HOME_SCREEN.job_seeker);
  }, [hasProfile, nav]);

  const areas = options.data?.areas ?? [];
  const trades = options.data?.trades ?? [];
  const rows = pickedTrades(draft);
  const set = <K extends keyof JobSeekerDraft>(key: K, value: JobSeekerDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setRows = (next: TradeRow[]) => setDraft((d) => ({ ...d, trades: tradeRows(next) }));
  const move = (to: number) => {
    setNote(null);
    setStep(to);
  };

  // ---------------------------------------------------------------- step 0: the age check

  const confirmAge = async (): Promise<void> => {
    if (busy) return;
    const key = dobKey(dob.day, dob.month, dob.year);
    setUnder(false);
    setNote(null);
    if (!dobUsable(key, today)) {
      setNote({ step: STEP.age, text: 'Please enter your full date of birth: day, month and year.' });
      return;
    }
    // The same date that already passed: no second check.
    if (draft.ageConfirmed && draft.dateOfBirth === key) {
      setStep(STEP.work);
      return;
    }
    // On the phone first; then the server has the last word (it stores nothing).
    let check = checkAge(key, today);
    if (check === 'ok') {
      setBusy(true);
      try {
        if (!(await api.ageCheck(key)).adult) check = 'under18';
      } catch (e) {
        setNote({ step: STEP.age, text: plainError(t, e), refused: true });
        return;
      } finally {
        setBusy(false);
      }
    }
    if (check === 'ok') {
      setDraft((d) => ({ ...d, dateOfBirth: key, ageConfirmed: true }));
      setStep(STEP.work);
    } else {
      // Nothing about a minor is kept on the phone.
      setUnder(true);
      setDraft(emptyJobSeeker(MESSAGE_LANGUAGE));
    }
  };

  // ---------------------------------------------------------------- step 1: the work

  const qLow = q.trim().toLowerCase();
  const tradeNames = trades.map((tr) => tr.name);
  const shownTrades = trades.filter((tr) => !qLow || tr.name.toLowerCase().includes(qLow) || t2(tr.name).includes(qLow) || (ALSO_CALLED.get(tr.name.toLowerCase()) ?? '').includes(qLow));
  const canAddOwn = qLow.length > 1 && !tradeNames.some((name) => name.toLowerCase() === qLow || t2(name) === qLow);
  const applyTrades = (result: { rows: TradeRow[]; full: boolean }) => {
    if (result.full) {
      setNote({ step: STEP.work, text: t2('You can pick up to {n}. Remove one to add another.', { n: MAX_TRADES }) });
      return;
    }
    setNote(null);
    setRows(result.rows);
    setQ('');
    setAllWork(false);
  };
  // The design's pictures for the works of the server's own list; with none of them on it, the list itself.
  const workTiles = pictured(WORK_PICTURES, tradeNames);
  const showWorkList = allWork || qLow.length > 0 || workTiles.length === 0;

  // ---------------------------------------------------------------- step 3: where he stays

  const pickArea = (name: string, pincode: string, pin: JobSeekerDraft['pin'] = null) => {
    // Only the area and its PIN code are kept. For an area that is not in the list also its place to about a kilometre: never the phone's own.
    setDraft((d) => ({ ...d, area: name, pincode, pin }));
    setQa('');
    setNote(null);
  };
  const locate = async (): Promise<void> => {
    if (locating) return;
    setLocating(true);
    setNote(null);
    const result = await readPin();
    setLocating(false);
    if (result.status !== 'ok') {
      setNote({ step: STEP.home, text: result.status === 'denied' ? 'Location is switched off for Laboura. Pick your area from the list.' : 'We could not find where you are. Pick your area from the list.' });
      return;
    }
    const where = areaFromLocation(areas, result.pin, result.postalCode, result.areaName);
    const found = where.area;
    if (!found) {
      setNote({ step: STEP.home, text: 'We could not match your place to an area in our list. Pick the nearest area from the list.' });
      return;
    }
    pickArea(found, where.pincode ?? '', areas.some((a) => a.name === found) ? null : where.pin);
  };
  const qaLow = qa.trim().toLowerCase();
  const shownAreas = areas.filter((a) => !qaLow || a.name.toLowerCase().includes(qaLow) || a.pincode.includes(qaLow)).slice(0, 40);
  const showAreaList = qaLow.length > 0 || !draft.area;
  /** Laboura works all over India and the list is short: an area that is not in it can be typed. */
  const typedArea = qa.trim().replace(/\s+/g, ' ').slice(0, 120);
  const ownArea = typedArea.length > 2 && !/^\d+$/.test(typedArea) && !areas.some((a) => a.name.toLowerCase() === typedArea.toLowerCase()) ? typedArea : '';

  // ---------------------------------------------------------------- step 5: the salary

  const byDay = draft.salaryPeriod === 'daily';
  const firstTrade = trades.find((tr) => tr.name === rows[0]?.trade);
  const hint = salaryHint(firstTrade, draft);
  const usual = hint && hint.maxPaise > 0 && firstTrade ? { minPaise: hint.minPaise, maxPaise: hint.maxPaise, work: firstTrade.name } : null;

  // ---------------------------------------------------------------- step 9: send

  const doc = terms.data && terms.data.consents.length > 0 ? terms.data : null;
  const permissions: { key: string; text: string; required: boolean }[] = doc
    ? doc.consents.map((c) => {
        const own = permissionReading(c);
        return { key: c.purpose, text: `${(own ?? c).title}${c.required || c.title.includes('(optional)') ? '' : ` ${t2('(if you want)')}`}: ${(own ?? c).description}`, required: c.required };
      })
    : PERMISSIONS.map((text) => ({ key: text, text, required: true }));
  const ready = !terms.isLoading && permissions.every((p) => !p.required || ticks[p.key] === true);

  /** The ticks, saved on the person's own link. False: nothing was saved, and the home screen asks for it. */
  const savePermission = async (profileId: string): Promise<boolean> => {
    if (!doc) return false;
    try {
      const token = tokenFromLink((await api.sheetLink(profileId, 'registration')).url);
      if (!token) return false;
      const open = await steps.registrationStatus(token, null);
      if (open.otpRequired || !openWithoutCode(open)) return false;
      if (open.steps.consent) return true;
      await steps.submitConsent(token, PAGE_PASS_REQUEST_ID, doc.consents.filter((c) => ticks[c.purpose] === true).map((c) => c.purpose), doc.hash);
      return true;
    } catch {
      return false;
    }
  };
  const send = async (): Promise<void> => {
    if (sending) return;
    if (!ready) {
      setTried(true);
      return;
    }
    // Every step once more: nothing goes out with an answer missing.
    const missing = firstProblem(draft, today);
    if (missing) {
      setNote(missing);
      setStep(missing.step);
      return;
    }
    setSending(true);
    setNote(null);
    sent.current = true;
    // The area's centre stands for the place (the old form's rule when there is no GPS pin).
    const form = toJobSeekerForm(draft, areas, today);
    let result: RegisterResult;
    try {
      // PIN sign-in: a sign-up needs no code (the old app sends this same marker).
      result = await api.registerJobSeeker(form, { requestId: PIN_PROOF, code: '' });
    } catch (e) {
      const problem = registerProblem(t, e);
      if (problem.kind === 'exists') {
        // The account already has this profile: open it.
        await refreshAccount();
        nav.replace(HOME_SCREEN.job_seeker);
        return;
      }
      sent.current = false;
      setSending(false);
      if (problem.kind === 'under18') {
        setUnder(true);
        setDraft(emptyJobSeeker(MESSAGE_LANGUAGE));
        setStep(STEP.age);
      } else if (problem.kind === 'step') {
        setNote({ step: problem.step, text: problem.text, refused: true });
        setStep(problem.step);
      } else {
        setNote({ step: STEP.permission, text: problem.text, refused: true, call: problem.kind === 'already' });
      }
      return;
    }
    // What the person typed, for the ID card of the last page.
    const card: SeekerCard = {
      name: form.fullName,
      code: result.profile.code,
      work: rows.map((row) => ({ name: tradeLabel(row), years: row.years })),
      area: form.area,
      travelKm: form.travelKm,
      salaryMinPaise: form.salaryMinPaise,
      daily: form.salaryPeriod === 'daily',
      shift: form.shift,
      jobType: form.jobType,
      languages: form.languagesSpoken,
    };
    // Saved on the server. From here nothing can make it look unsent.
    await refreshAccount();
    setActiveProfileId(result.profile.id);
    // The answers leave the phone's draft.
    setDraft(emptyJobSeeker(MESSAGE_LANGUAGE));
    await clearDraft('job_seeker').catch(() => undefined);
    if (result.existing) {
      nav.replace(HOME_SCREEN.job_seeker);
      return;
    }
    const permission = await savePermission(result.profile.id);
    setDone({ card, permission });
    setStep(STEP.done);
    setSending(false);
  };

  const next = () => {
    if (step === STEP.age) {
      void confirmAge();
      return;
    }
    const text = stepProblem(step, draft, today);
    if (text) {
      setNote({ step, text });
      return;
    }
    move(step + 1);
  };

  // ---------------------------------------------------------------- the screen

  const needsLists = step >= STEP.work && step < LAST_STEP;
  const listsLoading = needsLists && options.isLoading;
  const listsFailed = needsLists && !options.isLoading && !options.data;
  const kicker = step < LAST_STEP ? t2('{n} of {total}', { n: step + 1, total: 10 }) : 'You are in';
  const progress = Math.round((Math.min(step + 1, 10) / 10) * 100);
  const shown = note && note.step === step ? note : null;
  const supportPhone = support.phone;

  // Beside the button: at the top of a long page it was out of sight, and Continue looked dead (phone run, 26 Dec 2026).
  const noteCard = shown ? (
    <Note tone={shown.refused ? 'bad' : 'warn'}>
      <Col gap={8}>
        <Txt v="note" color={NOTE_FG[shown.refused ? 'bad' : 'warn']} testID="j1-note">
          {shown.text}
        </Txt>
        {shown.call && supportPhone ? <Btn label={t2('Call Laboura {phone}', { phone: supportPhone })} d={ic.phone} variant="line" size="sm" onPress={() => openUrl(callUrl(supportPhone))} testID="j1-call" /> : null}
        {shown.call ? <AskForCall profileId={null} topic="registration" variant="line" note="Was registered by the team on a call before. Wants to use the app." testID="j1-ask" /> : null}
      </Col>
    </Note>
  ) : null;

  const footer =
    step === LAST_STEP ? (
      <>
        {meetings ? <Btn label="See jobs" onPress={() => nav.replace('J3Jobs')} testID="j1-jobs" /> : null}
        <Btn label="Go to my home" variant={meetings ? 'line' : 'primary'} onPress={() => nav.replace(HOME_SCREEN.job_seeker)} testID="j1-home" />
        {meetings && done?.permission ? null : <Btn label={meetings ? 'Give my permission' : done?.permission ? 'Do my photo and ID check now' : 'Do my permission, photo and ID check now'} variant="line" onPress={() => nav.replace('J9Verify')} testID="j1-go-on" />}
      </>
    ) : step === STEP.permission ? (
      <Btn label={sending ? 'Sending…' : 'Enter Laboura'} variant={ready ? 'primary' : 'dis'} disabled={sending || listsLoading || listsFailed} onPress={() => void send()} testID="j1-next" />
    ) : (
      <Btn label={busy ? 'Checking…' : 'Continue'} disabled={busy || listsLoading || listsFailed} onPress={next} testID="j1-next" />
    );

  return (
    <Screen
      testID="j1-register"
      header={
        <Header
          back={step < LAST_STEP}
          onBack={() => (step > STEP.age ? move(step - 1) : nav.back())}
          kicker={kicker}
          title={TITLES[step] ?? TITLES[0]}
          progress={progress}
          right={
            step < LAST_STEP ? (
              <Txt v="tiny" w={600} color={C.white} onPress={() => nav.go('X2Help')} testID="j1-help">
                Need help?
              </Txt>
            ) : null
          }
        />
      }
      footer={
        <>
          {noteCard}
          <TickMissing show={step === STEP.permission && tried && !ready && !terms.isLoading} testID="j1-tick-missing" />
          {footer}
        </>
      }
    >
      {listsLoading ? <Txt v="note">Loading…</Txt> : null}
      {listsFailed ? (
        <>
          <Note tone="bad">{plainError(t, options.error)}</Note>
          <Btn label="Try again" variant="line" onPress={() => void options.refetch()} testID="j1-retry" />
        </>
      ) : null}

      {step === STEP.age ? (
        <>
          <Txt v="note" size={16}>Tell us your date of birth. You must be 18 or older to get a job here.</Txt>
          <Row gap={8} align="flex-start">
            <Col style={{ flex: 10 }}>
              <Input label="Day" value={dob.day} onChangeText={(text) => setDob((old) => ({ ...old, day: text.replace(/\D/g, '').slice(0, 2) }))} placeholder="DD" keyboardType="number-pad" maxLength={2} testID="j1-dob-day" />
            </Col>
            <Col style={{ flex: 18 }}>
              <Select label="Month" options={MONTHS} value={dob.month || 'Choose'} onChange={(month) => setDob((old) => ({ ...old, month }))} open={monthOpen} onToggle={() => setMonthOpen((open) => !open)} />
            </Col>
            <Col style={{ flex: 13 }}>
              <Input label="Year" value={dob.year} onChangeText={(text) => setDob((old) => ({ ...old, year: text.replace(/\D/g, '').slice(0, 4) }))} placeholder="YYYY" keyboardType="number-pad" maxLength={4} testID="j1-dob-year" />
            </Col>
          </Row>
          <Txt v="tiny" muted>The same date as on your ID card.</Txt>
          <RegisteredBefore testID="j1-before" />
          {under ? (
            <Note tone="warn">
              <Txt v="note" color={NOTE_FG.warn} testID="j1-under18">
                {rich('<b>You are under 18.</b> Laboura jobs are for people 18 and older. Please come back on your 18th birthday. We have not kept your date of birth or any answer from this form.')}
              </Txt>
            </Note>
          ) : null}
        </>
      ) : null}

      {step === STEP.work && options.data ? (
        <>
          {rows.length > 0 ? (
            <Row wrap gap={8}>
              <Txt v="small" muted w={600}>Your work:</Txt>
              {rows.map((row) => (
                <Chip key={`${row.trade}-${row.otherName}`} label={t2('Remove {work}', { work: t2(tradeLabel(row)) })} on onPress={() => setRows(rows.filter((x) => x !== row))}>
                  <Txt v="small" w={700} color={C.blue} style={{ flexShrink: 1 }}>{tradeLabel(row)}</Txt>
                  <Icon d={ic.x} size={14} color={C.blue} sw={2.6} />
                </Chip>
              ))}
              <Txt v="tiny" muted>{t2('You can pick up to {n}.', { n: MAX_TRADES })}</Txt>
            </Row>
          ) : (
            <Txt v="note" size={16}>{t2('You can pick up to {n}.', { n: MAX_TRADES })}</Txt>
          )}
          <SearchField label="Search work" placeholder="Type your work: cook, driver…" value={q} onChangeText={setQ} testID="j1-work-search" />
          {showWorkList ? (
            <>
              <View style={styles.listBox}>
                <ScrollView style={{ maxHeight: 400 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                  {shownTrades.map((tr) => {
                    const on = rows.some((row) => row.trade === tr.name);
                    const also = ALSO_CALLED.get(tr.name.toLowerCase()) ?? '';
                    const byOther = qLow !== '' && !tr.name.toLowerCase().includes(qLow) && !t2(tr.name).includes(qLow) && also !== '';
                    return (
                      <Pressable key={tr.id} onPress={() => applyTrades(toggleTrade(rows, tr.name))} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.listRow, on ? { backgroundColor: C.blue100 } : null]} testID={`j1-trade-${tr.name}`}>
                        <Col grow>
                          <Txt v="small" w={600} size={15.5}>{tr.name}</Txt>
                          {byOther ? <Txt v="cap" muted>{t2('also called: {words}', { words: also })}</Txt> : null}
                        </Col>
                        {on ? <Icon d={ic.check} size={18} color={C.blue} sw={3} /> : null}
                      </Pressable>
                    );
                  })}
                  {canAddOwn ? (
                    <Pressable onPress={() => applyTrades(addOwnTrade(rows, q, tradeNames))} accessibilityRole="button" style={styles.addRow} testID="j1-add-own">
                      <Icon d={ic.plus} size={20} color={C.orangeText} />
                      <Col grow>
                        <Txt v="small" w={600} color={C.orangeText}>{t2('Add "{words}" as my work', { words: q.trim() })}</Txt>
                        <Txt v="cap" color={C.orangeText} size={12}>Not in the list? Add it in your own words.</Txt>
                      </Col>
                    </Pressable>
                  ) : null}
                  {shownTrades.length === 0 && !canAddOwn ? (
                    <View style={styles.listRow}>
                      <Txt v="small" muted>No work with this name. Type a little more to add your own.</Txt>
                    </View>
                  ) : null}
                </ScrollView>
              </View>
              {workTiles.length > 0 ? (
                <Btn
                  label="Show the pictures"
                  variant="line"
                  size="sm"
                  onPress={() => {
                    setAllWork(false);
                    setQ('');
                  }}
                  testID="j1-pictures"
                />
              ) : null}
            </>
          ) : (
            <>
              <Txt v="lbl">Or tap a picture</Txt>
              <Grid cols={3}>
                {workTiles.map((tile) => (
                  <PictureTile key={tile.name} label={tile.name} d={tile.d} on={rows.some((row) => row.trade === tile.name)} onPress={() => applyTrades(toggleTrade(rows, tile.name))} testID={`j1-trade-${tile.name}`} />
                ))}
                <PictureTile label="All work" d={ALL_PICTURE} onPress={() => setAllWork(true)} testID="j1-all-work" />
              </Grid>
            </>
          )}
        </>
      ) : null}

      {step === STEP.years && options.data ? (
        <>
          {rows.map((row, i) => {
            const name = t2(tradeLabel(row));
            const y = row.years;
            const setY = (v: number) => setRows(rows.map((x, at) => (at === i ? { ...x, years: v } : x)));
            return (
              <Card key={`${row.trade}-${row.otherName}`} gap={12}>
                <Txt v="h2">{t2('How many years have you worked as {work}?', { work: name })}</Txt>
                <Stepper
                  value={y === null ? '–' : y === 0 ? 'New' : String(y)}
                  unit={y === null ? 'tap + or −' : y === 0 ? 'or less than 1 year' : y === 1 ? 'year' : 'years'}
                  onDown={() => setY(Math.max(0, (y ?? 1) - 1))}
                  onUp={() => setY(Math.min(50, (y ?? 0) + 1))}
                  downLabel={t2('Fewer years as {work}', { work: name })}
                  upLabel={t2('More years as {work}', { work: name })}
                />
                {/* One choice: Laboura's server keeps whole years, so new and under a year are both 0. */}
                <Chip label={t2('I am new as {work}, or less than 1 year', { work: name })} on={y === 0} onPress={() => setY(0)} center style={{ alignSelf: 'stretch' }}>
                  <Txt v="small" w={600} color={y === 0 ? C.blue : C.navy}>I am new, or less than 1 year</Txt>
                </Chip>
              </Card>
            );
          })}
          <Note tone="info">Tap + or − to set the years. Say the true number. The business will ask you at the interview.</Note>
        </>
      ) : null}

      {step === STEP.home && options.data ? (
        <>
          <Btn label={locating ? 'Finding your area…' : 'Use my location'} d={LOCATE_ICON} disabled={locating} onPress={() => void locate()} testID="j1-locate" />
          {draft.area ? (
            <Card gap={8}>
              <AreaRing area={draft.area} />
              <Txt v="tiny" muted>Your area</Txt>
              <Txt v="h2" testID="j1-area">{draft.area}</Txt>
              <Input label="PIN code" value={draft.pincode} onChangeText={(text) => set('pincode', text.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} testID="j1-pincode" />
            </Card>
          ) : null}
          <SearchField label="Type your area" placeholder={draft.area ? 'Not right? Type another area' : 'Type your area or PIN code'} value={qa} onChangeText={setQa} testID="j1-area-search" />
          {showAreaList ? (
            <View style={styles.listBox}>
              <ScrollView style={{ maxHeight: 320 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                {shownAreas.map((a) => (
                  <Pressable key={`${a.name}-${a.pincode}`} onPress={() => pickArea(a.name, a.pincode)} accessibilityRole="button" accessibilityState={{ selected: a.name === draft.area }} style={styles.listRow} testID={`j1-area-${a.name}`}>
                    <Txt v="small" w={600} style={{ flex: 1 }}>{a.name}</Txt>
                    <Txt v="tiny" muted>{a.pincode}</Txt>
                  </Pressable>
                ))}
                {ownArea ? (
                  <Pressable onPress={() => pickArea(ownArea, draft.pincode)} accessibilityRole="button" style={styles.addRow} testID="j1-area-own">
                    <Icon d={ic.plus} size={20} color={C.orangeText} />
                    <Txt v="small" w={600} color={C.orangeText} style={{ flex: 1 }}>{t2('Use "{words}" as my area', { words: ownArea })}</Txt>
                  </Pressable>
                ) : null}
                {shownAreas.length === 0 && !ownArea ? (
                  <View style={styles.listRow}>
                    <Txt v="small" muted>We do not have this area in our list yet. Pick the nearest one.</Txt>
                  </View>
                ) : null}
              </ScrollView>
            </View>
          ) : null}
          <Note tone="ok">
            <Row gap={10}>
              <Icon d={ic.lock} size={20} color={NOTE_FG.ok} sw={2} />
              <Txt v="note" color={NOTE_FG.ok} style={{ flex: 1 }}>
                {rich('We keep only your <b>area and PIN code</b>. Not your house, not your exact place.')}
              </Txt>
            </Row>
          </Note>
        </>
      ) : null}

      {step === STEP.travel && options.data ? (
        <>
          <Row gap={8}>
            <Icon d={ic.pin} size={18} color={C.blue} sw={2} />
            <Txt v="small" style={{ flex: 1 }}>
              {rich('You stay in <b>{area}</b>', { area: draft.area })}
            </Txt>
          </Row>
          <Txt v="lbl">How far from home can you go for work?</Txt>
          <AreaRing area={draft.travelKm === null ? draft.area : `${draft.area} · ${t2('{n} km', { n: draft.travelKm })}`} />
          <Seg options={DISTANCES} value={draft.travelKm === null ? '' : `${draft.travelKm} km`} onChange={(label) => set('travelKm', Number.parseInt(label, 10))} />
        </>
      ) : null}

      {step === STEP.salary && options.data ? (
        <>
          <Txt v="lbl">How do you want to be paid?</Txt>
          <Seg
            options={PAY_PERIODS.map(([label]) => label)}
            value={labelOf(PAY_PERIODS, draft.salaryPeriod)}
            onChange={(label) => {
              const period = valueOf(PAY_PERIODS, label);
              // A month's salary is not a day's: the amounts start again.
              if (period && period !== draft.salaryPeriod) setDraft((d) => ({ ...d, salaryPeriod: period, salaryMinPaise: null, salaryMaxPaise: null }));
            }}
          />
          <Txt v="note" size={16}>
            {rich(byDay ? 'What is the <b>lowest</b> salary you will take each day?' : 'What is the <b>lowest</b> salary you will take each month?')}
          </Txt>
          <SalaryCard label={byDay ? 'Lowest salary, per day' : 'Lowest salary, per month'} paise={draft.salaryMinPaise} onChange={(paise) => set('salaryMinPaise', paise)} daily={byDay} usual={usual} testID="j1-salary-min" />
          {usual ? (
            <Note tone={hint?.aboveRange ? 'warn' : 'info'}>
              <Txt v="note" color={NOTE_FG[hint?.aboveRange ? 'warn' : 'info']} testID="j1-usual">
                {t2('Usual pay for {work} in Bengaluru: {from} to {to} a month.', { work: t2(usual.work), from: rupees(usual.minPaise), to: rupees(usual.maxPaise) })}
                {hint?.aboveRange ? ` ${t2('You ask for more than that, so fewer jobs will suit you.')}` : null}
              </Txt>
            </Note>
          ) : null}
          <Txt v="note" size={16}>{rich('And what salary do you <b>hope</b> for?')}</Txt>
          <SalaryCard label={byDay ? 'Salary you hope for, per day' : 'Salary you hope for, per month'} paise={draft.salaryMaxPaise} onChange={(paise) => set('salaryMaxPaise', paise)} daily={byDay} testID="j1-salary-max" />
          <Txt v="tiny" muted center>A business may still offer you more.</Txt>
        </>
      ) : null}

      {step === STEP.when && options.data ? (
        <>
          <Txt v="lbl">When can you work?</Txt>
          <Seg
            options={SHIFTS.map(([label]) => label)}
            value={labelOf(SHIFTS, draft.shift)}
            onChange={(label) => {
              const shift = valueOf(SHIFTS, label);
              if (shift) set('shift', shift);
            }}
          />
          <Txt v="lbl">When can you start?</Txt>
          <Seg
            options={STARTS}
            value={startChoiceOf(draft.availableFrom, today)}
            onChange={(label) => {
              if (isStartChoice(label)) set('availableFrom', startDate(label, today));
            }}
          />
          <Txt v="lbl">What kind of job?</Txt>
          <Col gap={8}>
            {JOB_TYPES.map(([label, sub, value]) => (
              <Chip key={value} label={label} block on={draft.jobType === value} onPress={() => set('jobType', value)} style={{ minHeight: 60 }}>
                <Col grow>
                  <Txt v="small" w={600} size={16}>{label}</Txt>
                  <Txt v="cap" muted size={13}>{sub}</Txt>
                </Col>
              </Chip>
            ))}
          </Col>
        </>
      ) : null}

      {step === STEP.you && options.data ? (
        <>
          <Input label="Your full name (same as on your ID card)" value={draft.fullName} onChangeText={(text) => set('fullName', text)} testID="j1-name" />
          <Txt v="lbl">Gender</Txt>
          <Seg
            options={GENDERS.map(([label]) => label)}
            value={labelOf(GENDERS, draft.gender)}
            onChange={(label) => {
              const gender = valueOf(GENDERS, label);
              if (gender) set('gender', gender);
            }}
          />
          <Note tone="info">Businesses see only your first name until an interview is fixed. They never see your number.</Note>
        </>
      ) : null}

      {step === STEP.languages && options.data ? (
        <>
          <Txt v="lbl">Tap every language you can speak</Txt>
          <Row wrap gap={8}>
            {LANGUAGES.map((name) => {
              const on = draft.languagesSpoken.includes(name);
              return <Chip key={name} label={name} on={on} onPress={() => set('languagesSpoken', on ? draft.languagesSpoken.filter((x) => x !== name) : [...draft.languagesSpoken, name])} />;
            })}
          </Row>
        </>
      ) : null}

      {step === STEP.permission && options.data ? (
        <>
          <Card variant="dash" gap={6} style={{ padding: 12 }}>
            <Input
              label="Partner code (only if someone sent you)"
              value={draft.referralCode ?? ''}
              onChangeText={(text) => set('referralCode', text.replace(/\s/g, '').toUpperCase().slice(0, 40))}
              placeholder="RF-…"
              testID="j1-partner-code"
            />
          </Card>
          {doc ? <LegalBox summaryHtml={doc.summaryHtml} bodyHtml={doc.bodyHtml} version={doc.version} testID="j1-legal" /> : null}
          <Txt v="lbl">
            Your permission <Txt v="lbl" muted w={400}>{permissions.every((p) => p.required) ? '· all are needed' : '· needed, unless it says "if you want"'}</Txt>
          </Txt>
          {terms.isLoading ? <Txt v="note" testID="j1-terms-loading">Loading…</Txt> : null}
          {terms.isLoading
            ? null
            : permissions.map((p) => (
                <Tick key={p.key} on={ticks[p.key] === true} warn={p.required && ticks[p.key] !== true && tried} onPress={() => setTicks((cur) => ({ ...cur, [p.key]: cur[p.key] !== true }))}>
                  {p.text}
                </Tick>
              ))}
          {doc && doc.consents.some((c) => permissionReading(c)) ? (
            <Card gap={6} testID="j1-english">
              <Txt v="tiny" muted>This is the English text in your language, to help you read it. You agree to the English text.</Txt>
              <Txt v="link" size={14} onPress={() => setEnglish((on) => !on)} testID="j1-english-toggle">{english ? 'Hide the English text' : 'See the English text'}</Txt>
              {english ? doc.consents.map((c) => <Txt key={c.purpose} v="tiny">{`${c.title}: ${c.description}`}</Txt>) : null}
            </Card>
          ) : null}
          <Txt v="tiny" muted>
            {'Nothing is sent until you tap Enter Laboura. You can ask us to delete your details any time, from Me. '}
            <Txt v="link" size={14} onPress={() => nav.go('X4Privacy')} testID="j1-privacy">Read the privacy notice</Txt>
          </Txt>
        </>
      ) : null}

      {step === STEP.done && done ? (
        <>
          <Col gap={4}>
            <Txt v="big" center testID="j1-done-name">{t2('You are in, {name}', { name: done.card.name })}</Txt>
            <Txt v="note" center>Your Laboura ID is ready. You can use the app now.</Txt>
          </Col>
          <View testID="j1-done-card">
            <SeekerIdCard card={done.card} verified={false} />
          </View>
          {meetings ? (
            <Note tone="info">{done.permission ? 'Next: see the jobs that suit you and tap Interested. It is free. Your ID check comes only when a business also says yes.' : 'Next: give your permission. Then you see the jobs that suit you and tap Interested. It is free.'}</Note>
          ) : (
            <>
              <Card variant="focus" gap={6} testID="j1-done-next">
                <Txt v="h2">Add your photo and show your ID</Txt>
                <Txt v="small" muted>
                  {t2Join(
                    [
                      done.permission ? 'Your permission is saved. Your photo and ID check are still to do.' : 'Your permission, photo and ID check are still to do.',
                      account?.contactMe === true ? "Do them now, or later from your home screen, or with Laboura's team on a call." : 'Do them now, or later from your home screen.',
                    ],
                    ' ',
                  )}
                </Txt>
              </Card>
              <Txt v="note" center>When Laboura finds an interview for you, it shows in the app.</Txt>
            </>
          )}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  listBox: { borderWidth: 1.5, borderColor: C.blueLine, borderRadius: 16, backgroundColor: C.white, overflow: 'hidden' },
  listRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 48, paddingVertical: 6, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.page, backgroundColor: C.white },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: C.orange100 },
});

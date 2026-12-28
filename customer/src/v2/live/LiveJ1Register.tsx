import { useEffect, useRef, useState, type ComponentRef, type Dispatch, type SetStateAction } from 'react';
import { Keyboard, Pressable, StyleSheet, View, TextInput, useWindowDimensions } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { MESSAGE_LANGUAGE, PIN_PROOF, type JobSeekerForm, type RegisterResult, type Shift } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { todayKeyIst } from '@/components/form';
import { useI18n } from '@/i18n';
import { roughPin } from '@/lib/areaFromLocation';
import { clearDraft, useDraft } from '@/lib/drafts';
import { rupees } from '@/lib/money';
import { findWork, WorkList } from './workSearch';
import { MAX_TRADES, checkAge, emptyJobSeeker, toJobSeekerForm, type JobSeekerDraft, type TradeRow } from '@/screens/RegisterJobSeeker/form';
import { callUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { LegalBox } from '@/verify/LegalBox';
import { openWithoutCode, PAGE_PASS_REQUEST_ID, tokenFromLink } from '@/verify/stepsApi';
import { useStepsApi } from '@/verify/StepsApiProvider';
import { ExtrasPicker } from './extras';
import { LanguagePicker } from './LanguagePicker';
import { ConsentLinks, ConsentNotice, LockTick, PermissionTick, useReadGate } from './consentParts';
import { asTyped, t2 } from '../i18n';
import { rich } from '../i18n/rich';
import { CHOICE_PIC, Pic, workPic } from '../pictures';
import { useNav } from '../nav';
import { Between, Btn, C, Card, Chip, Col, Grid, Header, Icon, Input, MonthGrid, Need, Note, NOTE_FG, Row, Screen, Seg, Select, Stepper, TickMissing, Tile, Txt, ic } from '../ui';
import { PlacePicker } from './placePicker';
import { RealMap } from './RealMap';
import { AskForCall, RegisteredBefore } from './accountParts';
import { ALL_PICTURE, KindTile, LessPayTip, PayTip, PictureTile, SalaryCard, SearchField, SeekerIdCard, StartDate, TravelPicker, WORK_PICTURES, payLimit, pictured, topPays, type SeekerCard } from './designForms';
import {
  MONTHS,
  STEP,
  TRAVEL_KM,
  TRAVEL_START_KM,
  WHOLE_KARNATAKA_KM,
  nearBengaluru,
  wholeWords,
  addOwnTrade,
  dobKey,
  dobParts,
  dobUsable,
  firstProblem,
  jobSeekerProfile,
  pickedTrades,
  plainError,
  registerProblem,
  stepProblem,
  toggleTrade,
  usableStart,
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

const TITLES = ['When were you born?', 'What work do you do?', 'How long have you done it?', 'Which area do you live in?', 'How far can you travel?', 'What pay do you want?', 'When can you work?', 'What is your name?', 'Which languages do you speak?', 'Read, then agree', 'Welcome'] as const;

/** One line under each question: why Laboura asks it (owner, 26 Dec 2026: the pages must give trust, not only ask). */
const WHYS: readonly (string | undefined)[] = [
  '18 and above only. Businesses never see your date of birth.',
  'Pick up to 3 that you do best.',
  'New to it? That is fine too.',
  'To show you jobs near home. We never ask your house address.',
  'We look for jobs inside this distance.',
  'Usual pay gets you a job sooner.',
  'Pick what fits your day.',
  'Only your first name shows till an interview. Never your number.',
  'So you work where you can talk easily.',
  'Still only on your phone. It is sent when you tap Join.',
];

/** The tick for the terms, apart from the permissions: it is not sent as one. */
const TERMS_TICK = 'laboura_terms';

const SHIFTS: readonly (readonly [label: string, sub: string, value: Shift])[] = [
  ['Day', 'Same day hours', 'day'],
  ['Night', 'Same night hours', 'night'],
  ['Rotational', 'Changes every week', 'rotational'],
  ['Any shift', 'I can do all', 'any'],
];
const JOB_TYPES: readonly (readonly [label: string, sub: string, value: JobSeekerForm['jobType']])[] = [
  ['Full time', 'A full day of work, then home', 'full_time'],
  ['Part time', 'A few hours a day, or some days a week', 'part_time'],
  ['Stay at the workplace', 'The workplace gives you a room to live in', 'live_in'],
];
const GENDERS: readonly (readonly [label: string, value: JobSeekerForm['gender']])[] = [
  ['Male', 'male'],
  ['Female', 'female'],
  ['Other', 'other'],
];
/** The English names the server keeps (the old form's list). */


const LAST_STEP = STEP.done;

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
  const { width, fontScale } = useWindowDimensions();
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
  const yearBox = useRef<ComponentRef<typeof TextInput>>(null);
  const [under, setUnder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [allWork, setAllWork] = useState(false);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  /** How many times Continue or Join was tapped on this step with something still missing: those boxes are red. */
  const [tries, setTries] = useState(0);
  const tried = tries > 0;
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
    setTries(0);
    setStep(to);
  };

  // ---------------------------------------------------------------- step 0: the age check

  const confirmAge = async (): Promise<void> => {
    if (busy) return;
    const key = dobKey(dob.day, dob.month, dob.year);
    setUnder(false);
    setNote(null);
    if (!dobUsable(key, today)) {
      setTries((n) => n + 1);
      // All three are there and there is no such day: only that needs words.
      if (dob.day && dob.month && dob.year.length === 4) setNote({ step: STEP.age, text: 'There is no such date. Please check the day, the month and the year.' });
      return;
    }
    // The same date that already passed: no second check.
    if (draft.ageConfirmed && draft.dateOfBirth === key) {
      setTries(0);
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
      setTries(0);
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
  const shownTrades = findWork(trades, q);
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

  /** The rough point of the area on this form: the person's own, or the listed area's middle. */
  const areaPin = draft.pin ?? areas.find((a) => a.name === draft.area) ?? null;

  // ---------------------------------------------------------------- step 4: how far

  // The control starts at 8 km, and that is the answer until another is picked.
  useEffect(() => {
    if (step === STEP.travel && draft.travelKm === null) setDraft((d) => ({ ...d, travelKm: d.travelKm ?? TRAVEL_START_KM }));
  }, [step, draft.travelKm, setDraft]);
  const from = areaPin ? roughPin(areaPin) : null;
  const around = useQuery({
    queryKey: queryKeys.placesAround(from?.latitude ?? 0, from?.longitude ?? 0),
    queryFn: () => api.placesAround(from!),
    enabled: step === STEP.travel && from !== null,
    staleTime: 60 * 60_000,
  });
  /** What the chosen distance reaches: the areas by name, nearest first, and how many more than one step less. */
  const covered = (() => {
    const km = draft.travelKm;
    if (km === WHOLE_KARNATAKA_KM) return null;
    const all = (around.data ?? []).filter((place) => place.name.toLowerCase() !== draft.area.toLowerCase());
    if (km === null || all.length === 0) return null;
    const names = all.filter((place) => place.km <= km).map((place) => place.name);
    if (names.length === 0) return null;
    const before = [...TRAVEL_KM].reverse().find((less) => less < km) ?? 0;
    const added = before > 0 && !wholeWords(km) ? all.filter((place) => place.km > before && place.km <= km).map((place) => place.name) : [];
    // The furthest ones say most about the choice: some near, some at the edge.
    const show = names.length <= 12 ? names : [...names.slice(0, 6), ...names.slice(-6)];
    return { names, added: added.length, before, words: show.join(' · ') };
  })();

  // ---------------------------------------------------------------- step 5: the salary

  // Pay is by the month only (owner, 26 Dec 2026). A form begun before, by the day, still opens as it was typed.
  const byDay = draft.salaryPeriod === 'daily';
  // Every chosen work counts; what is asked is measured against the highest of them.
  const tops = byDay ? [] : topPays(trades, rows);
  const limit = payLimit(tops);
  const usual = limit?.usual ?? null;

  // ---------------------------------------------------------------- step 6: the kind of job

  // Three tiles side by side only when no word would break: not with large letters, a very narrow phone or long words.
  const kindsFit = width >= 340 && fontScale <= 1.15 && JOB_TYPES.every(([label, sub]) => `${t2(label)} ${t2(sub)}`.split(/\s+/).every((word) => word.length <= 11));

  // ---------------------------------------------------------------- step 9: send

  const doc = terms.data && terms.data.consents.length > 0 ? terms.data : null;
  const permissions = doc ? doc.consents.map((c) => ({ key: c.purpose, required: c.required })) : [];
  // No page of permissions, no sending: a tick that nobody records is not a permission (legal check, 26 Dec 2026).
  const gate = useReadGate(doc?.hash, () => setTicks({}));
  const [codeOpen, setCodeOpen] = useState(false);
  const ready = doc !== null && gate.read && ticks[TERMS_TICK] === true && permissions.every((p) => !p.required || ticks[p.key] === true);

  /** The ticks, saved on the person's own link. False: nothing was saved, and the home screen asks for it. */
  const savePermission = async (profileId: string, triesLeft = 2): Promise<boolean> => {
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
      // The profile is saved already, so a weak network must not leave it without its permission.
      if (triesLeft === 0) return false;
      await new Promise((resolve) => setTimeout(resolve, 300));
      return savePermission(profileId, triesLeft - 1);
    }
  };
  const send = async (): Promise<void> => {
    if (sending) return;
    if (!ready) {
      setTries((n) => n + 1);
      return;
    }
    // Every step once more: nothing goes out with an answer missing.
    const missing = firstProblem(draft, today);
    if (missing) {
      setStep(missing.step);
      setTries(1);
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
    if (stepProblem(step, draft, today)) {
      setTries((n) => n + 1);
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
  /** The whole step asks one thing and it is not answered. */
  const bad = (name: 'work' | 'travel' | 'languages') => step === STEP[name] && stepProblem(step, draft, today) !== null && tries;
  const dobDone = dobUsable(dobKey(dob.day, dob.month, dob.year), today);

  /** One box done, the next one opens by itself (owner, 26 Dec 2026): date, month, year. "4" can only be the 4th, "1" may become 12. */
  const typeDay = (text: string) => {
    const day = text.replace(/\D/g, '').slice(0, 2);
    setDob((old) => ({ ...old, day }));
    const done = day.length === 2 || Number(day) > 3;
    if (!done || day.length < dob.day.length) return;
    if (dob.month) yearBox.current?.focus();
    else {
      Keyboard.dismiss();
      setMonthOpen(true);
    }
  };
  const typeYear = (text: string) => {
    const year = text.replace(/\D/g, '').slice(0, 4);
    setDob((old) => ({ ...old, year }));
    if (year.length === 4) Keyboard.dismiss();
  };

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
        <Btn label="Finish my profile" onPress={() => nav.replace('J9Verify')} testID="j1-go-on" />
        {meetings ? <Btn label="See jobs" variant="line" onPress={() => nav.replace('J3Jobs')} testID="j1-jobs" /> : null}
        <Txt v="link" center onPress={() => nav.replace(HOME_SCREEN.job_seeker)} testID="j1-home" style={{ paddingVertical: 8 }}>
          {meetings ? 'Go to my home' : 'Later'}
        </Txt>
      </>
    ) : step === STEP.permission ? (
      <Btn label={sending ? 'Saving…' : 'Join'} variant={ready ? 'primary' : 'dis'} disabled={sending || listsLoading || listsFailed} onPress={() => void send()} testID="j1-next" />
    ) : (
      <Btn label={busy ? 'Checking…' : 'Continue'} disabled={busy || listsLoading || listsFailed} onPress={next} testID="j1-next" />
    );

  return (
    <Screen
      testID="j1-register"
      middle={step === STEP.years || step === STEP.travel}
      header={
        <Header
          back={step < LAST_STEP}
          onBack={() => (step > STEP.age ? move(step - 1) : nav.back())}
          kicker={kicker}
          title={TITLES[step] ?? TITLES[0]}
          sub={WHYS[step]}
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
          {step === STEP.work && rows.length > 0 ? (
            <View style={{ gap: 8 }} testID="j1-chosen">
              <Between>
                <Txt v="small" w={700}>You chose</Txt>
                <Txt v="small" muted w={600}>{t2('{n} of {total}', { n: rows.length, total: MAX_TRADES })}</Txt>
              </Between>
              <Row wrap gap={8}>
                {rows.map((row) => (
                  <Pressable key={`${row.trade}-${row.otherName}`} onPress={() => setRows(rows.filter((x) => x !== row))} accessibilityRole="button" accessibilityLabel={t2('Remove {work}', { work: t2(tradeLabel(row)) })} style={styles.chosen}>
                    <Icon d={ic.check} size={16} color={C.white} sw={3.2} />
                    <Txt v="small" w={700} color={C.white} style={{ flexShrink: 1 }}>{tradeLabel(row)}</Txt>
                    <Icon d={ic.x} size={14} color={C.white} sw={2.6} />
                  </Pressable>
                ))}
              </Row>
            </View>
          ) : null}
          <TickMissing show={step === STEP.permission && tried && doc !== null && gate.read && !ready} testID="j1-tick-missing" />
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
          <Row gap={8} align="flex-start">
            <Col style={{ flex: 10 }}>
              <Input label="Date" value={dob.day} onChangeText={typeDay} placeholder="DD" keyboardType="number-pad" maxLength={2} bad={!dobDone && !dob.day && tries} testID="j1-dob-day" />
            </Col>
            <Col style={{ flex: 18 }}>
              <Select label="Month" options={[]} value={dob.month || 'Choose'} onChange={() => undefined} open={false} onToggle={() => setMonthOpen((open) => !open)} bad={!dobDone && !dob.month && tries} />
            </Col>
            <Col style={{ flex: 13 }}>
              <Input label="Year" value={dob.year} onChangeText={typeYear} inputRef={yearBox} placeholder="YYYY" keyboardType="number-pad" maxLength={4} bad={!dobDone && dob.year.length < 4 && tries} testID="j1-dob-year" />
            </Col>
          </Row>
          {monthOpen ? (
            <MonthGrid
              months={MONTHS}
              value={dob.month}
              onPick={(month) => {
                setDob((old) => ({ ...old, month }));
                setMonthOpen(false);
                if (dob.year.length < 4) yearBox.current?.focus();
              }}
            />
          ) : null}
          <Txt v="tiny" muted>Use the same date of birth as on your government ID.</Txt>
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
          <SearchField label="Search work" placeholder="Type your work: cook, driver…" value={q} onChangeText={setQ} bad={bad('work')} testID="j1-work-search" />
          {showWorkList ? (
            <>
              <WorkList trades={trades} typed={q} isOn={(name) => rows.some((row) => row.trade === name)} onPick={(name) => applyTrades(toggleTrade(rows, name))} testPrefix="j1-trade">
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
                    <Txt v="small" muted>No work with this name. Type a little more to add your own.</Txt>
                  ) : null}
              </WorkList>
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
              <Need key={`${row.trade}-${row.otherName}`} on={y === null && tries} testID={`j1-years-red-${i}`}>
              <Card gap={12}>
                <Row gap={10}>
                  <Pic name={workPic(tradeLabel(row))} size={38} />
                  <Txt v="h2" style={{ flex: 1 }}>{name}</Txt>
                </Row>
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
              </Need>
            );
          })}
        </>
      ) : null}

      {step === STEP.home && options.data ? (
        <PlacePicker
          areas={areas}
          value={{ area: draft.area, pincode: draft.pincode, pin: draft.pin }}
          onChange={(change) => {
            setDraft((d) => ({ ...d, ...change({ area: d.area, pincode: d.pincode, pin: d.pin }) }));
            setNote(null);
          }}
          tries={tries}
          testPrefix="j1"
        />
      ) : null}

      {step === STEP.travel && options.data ? (
        <>
          <Row gap={8}>
            <Icon d={ic.pin} size={18} color={C.blue} sw={2} />
            <Txt v="small" style={{ flex: 1 }}>
              {rich('You stay in <b>{area}</b>', { area: draft.area })}
            </Txt>
          </Row>
          <Need on={bad('travel')} testID="j1-travel-red">
            <TravelPicker km={draft.travelKm ?? TRAVEL_START_KM} onChange={(km) => set('travelKm', km)} bengaluru={nearBengaluru(areaPin)} testID="j1-travel" />
          </Need>
          {/* A circle over the whole State says nothing on a map this small: words instead. */}
          {draft.travelKm === WHOLE_KARNATAKA_KM ? (
            <Card variant="soft" testID="j1-covers">
              <Txt v="h2">We look for jobs anywhere in Karnataka.</Txt>
            </Card>
          ) : areaPin ? (
            <RealMap at={{ latitude: areaPin.latitude, longitude: areaPin.longitude }} km={draft.travelKm ?? TRAVEL_START_KM} height={250} label={t2('Map of {area}', { area: draft.area })} testID="j1-travel-map" />
          ) : null}
          {covered ? (
            <Card variant="soft" gap={6} testID="j1-covers">
              <Txt v="h2">{covered.names.length === 1 ? t2('Covers 1 area') : t2('Covers {n} areas', { n: covered.names.length })}</Txt>
              <Txt v="small" muted>{asTyped(covered.words)}</Txt>
              {covered.added > 0 ? <Txt v="small" w={700}>{t2(covered.added === 1 ? '1 more area than {km} km' : '{n} more areas than {km} km', { n: covered.added, km: covered.before })}</Txt> : null}
            </Card>
          ) : null}
        </>
      ) : null}

      {step === STEP.salary && options.data ? (
        <>
          <PayTip works={tops} testID="j1-range" />
          <SalaryCard label="Least pay you will accept" paise={draft.salaryMinPaise} onChange={(paise) => set('salaryMinPaise', paise)} daily={byDay} from={limit?.from} bad={!draft.salaryMinPaise && tries} testID="j1-salary-min" />
          {usual && (draft.salaryMinPaise ?? 0) > usual.maxPaise ? (
            <Note tone="bad">
              <Col gap={8}>
                <Txt v="note" color={NOTE_FG.bad} testID="j1-usual">
                  {rich('<b>You may not get a job at this pay.</b> Most businesses pay up to {to} a month for {work}.', { to: rupees(usual.maxPaise), work: t2(usual.work) })}
                </Txt>
                <Btn label={t2('Change to {amount}', { amount: rupees(usual.maxPaise) })} variant="line" size="sm" onPress={() => set('salaryMinPaise', usual.maxPaise)} testID="j1-use-usual" />
              </Col>
            </Note>
          ) : null}
          <LessPayTip testID="j1-less-tip" />
          <SalaryCard label="Pay you would like" from={draft.salaryMinPaise} paise={draft.salaryMaxPaise} onChange={(paise) => set('salaryMaxPaise', paise)} daily={byDay} bad={!draft.salaryMaxPaise && tries} wrong={tried && draft.salaryMinPaise && draft.salaryMaxPaise && draft.salaryMaxPaise < draft.salaryMinPaise ? 'This is less than your least pay.' : null} testID="j1-salary-max" />
          {usual && (draft.salaryMinPaise ?? 0) <= usual.maxPaise && (draft.salaryMaxPaise ?? 0) > usual.maxPaise ? (
            <Txt v="small" muted testID="j1-like-high">Only a few businesses pay this much. We also show you jobs from your least pay up.</Txt>
          ) : null}
          <ExtrasPicker label="What else do you want? (optional)" offered={options.data?.jobSeeker?.wantedExtras ?? []} values={draft.wantedExtras ?? []} onChange={(next) => set('wantedExtras', next)} testID="j1-extras" />
        </>
      ) : null}

      {step === STEP.when && options.data ? (
        <>
          <Txt v="lbl">Shift</Txt>
          <Need on={!SHIFTS.some(([, , value]) => value === draft.shift) && tries} testID="j1-shift-red">
          <Grid cols={2} gap={8}>
            {SHIFTS.map(([label, sub, value]) => (
              <Chip key={value} label={label} block half pic={CHOICE_PIC[value]} on={draft.shift === value} onPress={() => set('shift', value)} style={{ minHeight: 60 }}>
                <Col grow>
                  <Txt v="small" w={600} size={16}>{label}</Txt>
                  <Txt v="cap" muted size={13}>{sub}</Txt>
                </Col>
              </Chip>
            ))}
          </Grid>
          </Need>
          <Txt v="lbl">When can you start?</Txt>
          <Need on={!usableStart(draft.availableFrom, today) && tries} testID="j1-start-red">
            <StartDate value={draft.availableFrom} today={today} onChange={(date) => set('availableFrom', date)} testID="j1-start" />
          </Need>
          <Txt v="lbl">Kind of job</Txt>
          <Need on={!draft.jobType && tries} gap={8} testID="j1-kind-red">
            {kindsFit ? (
              <Grid cols={3} gap={8}>
                {JOB_TYPES.map(([label, sub, value]) => (
                  <KindTile key={value} label={label} sub={sub} pic={CHOICE_PIC[value ?? ''] ?? 'work'} on={draft.jobType === value} onPress={() => set('jobType', value)} />
                ))}
              </Grid>
            ) : JOB_TYPES.map(([label, sub, value]) => (
              <Chip key={value} label={label} block pic={value ? CHOICE_PIC[value] : undefined} on={draft.jobType === value} onPress={() => set('jobType', value)} style={{ minHeight: 60 }}>
                <Col grow>
                  <Txt v="small" w={600} size={16}>{label}</Txt>
                  <Txt v="cap" muted size={13}>{sub}</Txt>
                </Col>
              </Chip>
            ))}
          </Need>
        </>
      ) : null}

      {step === STEP.you && options.data ? (
        <>
          <Input label="Full name, as on your ID card" value={draft.fullName} onChangeText={(text) => set('fullName', text)} bad={draft.fullName.trim().length < 2 && tries} testID="j1-name" />
          <Txt v="lbl">Gender</Txt>
          <Need on={!draft.gender && tries} testID="j1-gender-red">
          <Seg
            options={GENDERS.map(([label]) => label)}
            value={labelOf(GENDERS, draft.gender)}
            onChange={(label) => {
              const gender = valueOf(GENDERS, label);
              if (gender) set('gender', gender);
            }}
          />
          </Need>
        </>
      ) : null}

      {step === STEP.languages && options.data ? (
        <Need on={bad('languages')} testID="j1-languages-red">
          <LanguagePicker values={draft.languagesSpoken} onChange={(next) => set('languagesSpoken', next)} />
        </Need>
      ) : null}

      {step === STEP.permission && options.data ? (
        <>
          {terms.isLoading ? <Txt v="note" testID="j1-terms-loading">Loading…</Txt> : null}
          {!terms.isLoading && !doc ? (
            <>
              <View testID="j1-terms-failed">
                <Note tone="bad">We could not open the permission page. Check your internet and try again.</Note>
              </View>
              <Btn label="Try again" variant="line" onPress={() => void terms.refetch()} testID="j1-terms-retry" />
            </>
          ) : null}
          {doc ? (
            <>
              <LegalBox kind="job_seeker_terms" summaryHtml={doc.summaryHtml} bodyHtml={doc.bodyHtml} version={doc.version} hash={doc.hash} read={gate.read} onReadEnd={gate.markRead} changed={gate.changed} warn={tried && !gate.read} testID="j1-legal" />
              <LockTick
                on={ticks[TERMS_TICK] === true}
                locked={!gate.read}
                warn={ticks[TERMS_TICK] !== true && tried}
                label={t2("I have read Laboura's terms: the fee, the refund and the rules.")}
                onToggle={() => setTicks((cur) => ({ ...cur, [TERMS_TICK]: cur[TERMS_TICK] !== true }))}
              >
                <Txt v="tiny" w={500}>{"I have read Laboura's terms: the fee, the refund and the rules."}</Txt>
              </LockTick>
              <Txt v="lbl">
                Your permissions <Txt v="lbl" muted w={400}>{permissions.every((p) => p.required) ? '· all are needed' : '· needed, unless it says "if you want"'}</Txt>
              </Txt>
              <ConsentNotice kind="job_seeker" />
              {[...doc.consents].sort((a, b) => Number(b.required) - Number(a.required)).map((c) => (
                <PermissionTick
                  key={`${doc.hash}-${c.purpose}`}
                  consent={c}
                  on={ticks[c.purpose] === true}
                  locked={!gate.read}
                  warn={c.required && ticks[c.purpose] !== true && tried}
                  onToggle={() => setTicks((cur) => ({ ...cur, [c.purpose]: cur[c.purpose] !== true }))}
                />
              ))}
              <ConsentLinks consents={doc.consents} onPrivacy={() => nav.go('X4Privacy')} privacyTestID="j1-privacy" englishTestID="j1-english-toggle" />
            </>
          ) : null}
          {codeOpen ? (
            <Card variant="dash" gap={6} style={{ padding: 12 }}>
              <Input
                label="Partner code (only if someone sent you)"
                value={draft.referralCode ?? ''}
                onChangeText={(text) => set('referralCode', text.replace(/\s/g, '').toUpperCase().slice(0, 40))}
                placeholder="RF-…"
                testID="j1-partner-code"
              />
            </Card>
          ) : (
            <Pressable onPress={() => setCodeOpen(true)} accessibilityRole="button" style={styles.codeRow} testID="j1-partner-row">
              {draft.referralCode ? (
                <>
                  <Txt v="small" w={700} style={{ flexShrink: 1 }}>{t2('Partner code {code}', { code: draft.referralCode })} ✓</Txt>
                  <Txt v="link" size={14}>Change</Txt>
                </>
              ) : (
                <Txt v="link" size={14}>Did a partner send you? Add the code</Txt>
              )}
            </Pressable>
          )}
        </>
      ) : null}

      {step === STEP.done && done ? (
        <>
          <Txt v="big" center testID="j1-done-name">{t2('Your profile is ready, {name}', { name: done.card.name })}</Txt>
          <View testID="j1-done-card">
            <SeekerIdCard card={done.card} verified={false} />
          </View>
          <Card variant="focus" tone="due" gap={10} testID="j1-done-next">
            <Txt v="h2">{done.permission ? '2 steps left' : '3 steps left'}</Txt>
            <Txt v="small" muted>Businesses trust a checked profile. Finish it to be ready for an interview.</Txt>
            {[...(done.permission ? [] : ['Your permission']), 'Take a selfie', 'Show your government ID'].map((label, i) => (
              <Row key={label} gap={10}>
                <Tile small tone="orange">{String(i + 1)}</Tile>
                <Txt v="small" w={700}>{label}</Txt>
              </Row>
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  codeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 48, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.line },
  chosen: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.blue, borderRadius: 999, paddingVertical: 9, paddingHorizontal: 14, maxWidth: '100%' },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderRadius: 14, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: C.orange100 },
});

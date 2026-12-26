import { useEffect, useRef, useState, type ComponentRef, type Dispatch, type SetStateAction } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, View, TextInput } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { MESSAGE_LANGUAGE, PIN_PROOF, type JobSeekerForm, type Place, type RegisterResult, type Shift } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { todayKeyIst } from '@/components/form';
import { postalCodeAt, readPin } from '@/device/location';
import { useI18n } from '@/i18n';
import { areaFromLocation, roughPin } from '@/lib/areaFromLocation';
import { clearDraft, useDraft } from '@/lib/drafts';
import { rupees } from '@/lib/money';
import { useLater } from '@/lib/useLater';
import { MAX_TRADES, checkAge, emptyJobSeeker, salaryHint, toJobSeekerForm, type JobSeekerDraft, type TradeRow } from '@/screens/RegisterJobSeeker/form';
import { callUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { LegalBox } from '@/verify/LegalBox';
import { openWithoutCode, PAGE_PASS_REQUEST_ID, tokenFromLink } from '@/verify/stepsApi';
import { useStepsApi } from '@/verify/StepsApiProvider';
import { ALL_WORK } from '../data/lists';
import { LanguagePicker } from './LanguagePicker';
import { asTyped, t2 } from '../i18n';
import { permissionReading } from '../i18n/reading';
import { rich } from '../i18n/rich';
import { useNav } from '../nav';
import { Between, Btn, C, Card, Chip, Col, Grid, Header, Icon, Input, MonthGrid, Note, NOTE_FG, Row, Screen, Seg, Select, Stepper, Tick, TickMissing, Tile, Txt, ic } from '../ui';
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

const TITLES = ['When were you born?', 'What work do you do?', 'How long have you done it?', 'Which area do you live in?', 'How far can you travel?', 'What pay do you want?', 'When can you work?', 'What is your name?', 'Which languages do you speak?', 'Your permission', 'Welcome'] as const;

/** One line under each question: why Laboura asks it (owner, 26 Dec 2026: the pages must give trust, not only ask). */
const WHYS: readonly (string | undefined)[] = [
  'Our jobs are for people 18 and above. Businesses never see your date of birth.',
  'Pick what you do best, up to 3. We look for jobs in that work.',
  'New to it? That is fine too.',
  'So we can find work near you. We never ask for your house address.',
  'We look for jobs inside this distance.',
  'Stay in the range businesses pay, and you get a job sooner.',
  'Pick what fits your day.',
  'Businesses see only your first name until an interview is fixed. They never see your number.',
  'It helps us find a place where you can talk easily.',
  'What you typed is still only on this phone. It is sent when you tap Join.',
];

/** The tick for the terms, apart from the permissions: it is not sent as one. */
const TERMS_TICK = 'laboura_terms';

const DISTANCES = TRAVEL_KM.map((km) => `${km} km`);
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
  const yearBox = useRef<ComponentRef<typeof TextInput>>(null);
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
    const near = roughPin(result.pin);
    const around = await api.placesAround(near).catch(() => []);
    // The server's own small areas first ("JP Nagar 8th Phase"), then what the phone calls the place.
    const closest = around.find((place) => place.km <= 1) ?? null;
    const where = areaFromLocation(areas, result.pin, result.postalCode, result.areaName ?? closest?.name);
    const found = where.area ?? closest?.name ?? null;
    if (!found) {
      setNote({ step: STEP.home, text: 'We could not match your place to an area in our list. Pick the nearest area from the list.' });
      return;
    }
    // Measured from the person (to about a kilometre), never from the middle of the area: two phases of one area can be 4 km apart.
    pickArea(found, where.pincode ?? '', roughPin(result.pin));
  };
  /** The rough point of the area on this form: the person's own, or the listed area's middle. */
  const areaPin = draft.pin ?? areas.find((a) => a.name === draft.area) ?? null;
  const placeQuery = useLater(qa.trim(), 300);
  const placesFound = useQuery({
    queryKey: queryKeys.places(placeQuery),
    queryFn: () => api.places(placeQuery, areaPin ? { latitude: areaPin.latitude, longitude: areaPin.longitude } : null),
    enabled: step === STEP.home && placeQuery.length > 2 && !/^\d+$/.test(placeQuery),
    staleTime: 10 * 60_000,
  });
  // "JP Nagar" alone can be 4 km away from the right phase: its parts are offered at once.
  const partsOf = useQuery({
    queryKey: queryKeys.places(draft.area),
    queryFn: () => api.places(draft.area, areaPin ? { latitude: areaPin.latitude, longitude: areaPin.longitude } : null),
    enabled: step === STEP.home && draft.area.length > 2,
    staleTime: 10 * 60_000,
  });
  const parts = (partsOf.data ?? []).filter((place) => place.name.toLowerCase().startsWith(`${draft.area.toLowerCase()} `)).slice(0, 12);
  const pickPlace = async (place: Place, keepPincode = '') => {
    const pin = roughPin(place);
    pickArea(place.name, keepPincode, pin);
    if (keepPincode) return;
    const code = await postalCodeAt(place.latitude, place.longitude);
    if (code) setDraft((d) => (d.area === place.name && !d.pincode ? { ...d, pincode: code } : d));
  };
  const qaLow = qa.trim().toLowerCase();
  const shownAreas = areas.filter((a) => !qaLow || a.name.toLowerCase().includes(qaLow) || a.pincode.includes(qaLow)).slice(0, 40);
  const morePlaces = qaLow.length > 2 ? (placesFound.data ?? []).filter((place) => !shownAreas.some((a) => a.name.toLowerCase() === place.name.toLowerCase())) : [];
  const showAreaList = qaLow.length > 0 || !draft.area;
  /** Laboura works all over India and the list is short: an area that is not in it can be typed. */
  const typedArea = qa.trim().replace(/\s+/g, ' ').slice(0, 120);
  const ownArea = typedArea.length > 2 && !/^\d+$/.test(typedArea) && !areas.some((a) => a.name.toLowerCase() === typedArea.toLowerCase()) ? typedArea : '';

  // ---------------------------------------------------------------- step 4: how far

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
    const all = (around.data ?? []).filter((place) => place.name.toLowerCase() !== draft.area.toLowerCase());
    if (km === null || all.length === 0) return null;
    const names = all.filter((place) => place.km <= km).map((place) => place.name);
    if (names.length === 0) return null;
    const before = [...TRAVEL_KM].reverse().find((less) => less < km) ?? 0;
    const added = before > 0 ? all.filter((place) => place.km > before && place.km <= km).map((place) => place.name) : [];
    // The furthest ones say most about the choice: some near, some at the edge.
    const show = names.length <= 12 ? names : [...names.slice(0, 6), ...names.slice(-6)];
    return { names, added: added.length, before, words: show.join(' · ') };
  })();

  // ---------------------------------------------------------------- step 5: the salary

  // Pay is by the month only (owner, 26 Dec 2026). A form begun before, by the day, still opens as it was typed.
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
    : [];
  // No page of permissions, no sending: a tick that nobody records is not a permission (legal check, 26 Dec 2026).
  const ready = doc !== null && ticks[TERMS_TICK] === true && permissions.every((p) => !p.required || ticks[p.key] === true);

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
          <TickMissing show={step === STEP.permission && tried && doc !== null && !ready} testID="j1-tick-missing" />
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
              <Input label="Date" value={dob.day} onChangeText={typeDay} placeholder="DD" keyboardType="number-pad" maxLength={2} testID="j1-dob-day" />
            </Col>
            <Col style={{ flex: 18 }}>
              <Select label="Month" options={[]} value={dob.month || 'Choose'} onChange={() => undefined} open={false} onToggle={() => setMonthOpen((open) => !open)} />
            </Col>
            <Col style={{ flex: 13 }}>
              <Input label="Year" value={dob.year} onChangeText={typeYear} inputRef={yearBox} placeholder="YYYY" keyboardType="number-pad" maxLength={4} testID="j1-dob-year" />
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
                <Txt v="h2">{name}</Txt>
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
              {parts.length > 0 ? (
                <Col gap={8}>
                  <Txt v="small" w={700}>{t2('Which part of {area}?', { area: draft.area })}</Txt>
                  <Row wrap gap={8}>
                    {parts.map((place) => (
                      <Chip key={place.name} label={place.name.slice(draft.area.length + 1)} on={false} onPress={() => void pickPlace(place, draft.pincode)} />
                    ))}
                  </Row>
                </Col>
              ) : null}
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
                {morePlaces.map((place) => (
                  <Pressable key={`${place.name}-${place.city}-${place.latitude}`} onPress={() => void pickPlace(place)} accessibilityRole="button" style={styles.listRow} testID={`j1-place-${place.name}`}>
                    <Txt v="small" w={600} style={{ flex: 1 }}>{place.name}</Txt>
                    <Txt v="tiny" muted>{place.city}</Txt>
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
          {covered ? (
            <Card variant="soft" gap={6} testID="j1-covers">
              <Txt v="h2">{covered.names.length === 1 ? t2('Covers 1 area') : t2('Covers {n} areas', { n: covered.names.length })}</Txt>
              <Txt v="small" muted>{asTyped(covered.words)}</Txt>
              {covered.added > 0 ? <Txt v="small" w={700}>{t2('{n} more areas than {km} km', { n: covered.added, km: covered.before })}</Txt> : null}
            </Card>
          ) : null}
          <AreaRing area={draft.travelKm === null ? draft.area : `${draft.area} · ${t2('{n} km', { n: draft.travelKm })}`} />
          <Grid cols={3} gap={8}>
            {DISTANCES.map((label) => (
              <Chip key={label} label={label} on={label === `${draft.travelKm} km`} onPress={() => set('travelKm', Number.parseInt(label, 10))} center style={{ alignSelf: 'stretch' }} />
            ))}
          </Grid>
        </>
      ) : null}

      {step === STEP.salary && options.data ? (
        <>
          {usual ? (
            <Card variant="soft" gap={2} testID="j1-range">
              <Txt v="small" muted>{t2('What businesses in Bengaluru pay: {work}', { work: t2(usual.work) })}</Txt>
              <Txt v="h2">{t2('{from} to {to} a month', { from: rupees(usual.minPaise), to: rupees(usual.maxPaise) })}</Txt>
            </Card>
          ) : null}
          <SalaryCard label="Least pay you will accept" paise={draft.salaryMinPaise} onChange={(paise) => set('salaryMinPaise', paise)} daily={byDay} usual={usual} testID="j1-salary-min" />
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
          <SalaryCard label="Pay you would like" from={draft.salaryMinPaise} paise={draft.salaryMaxPaise} onChange={(paise) => set('salaryMaxPaise', paise)} daily={byDay} testID="j1-salary-max" />
          {usual && (draft.salaryMinPaise ?? 0) <= usual.maxPaise && (draft.salaryMaxPaise ?? 0) > usual.maxPaise ? (
            <Txt v="small" muted testID="j1-like-high">Only a few businesses pay this much. We also show you jobs from your least pay up.</Txt>
          ) : null}
        </>
      ) : null}

      {step === STEP.when && options.data ? (
        <>
          <Txt v="lbl">Shift</Txt>
          <Grid cols={2} gap={8}>
            {SHIFTS.map(([label, sub, value]) => (
              <Chip key={value} label={label} block on={draft.shift === value} onPress={() => set('shift', value)} style={{ minHeight: 60 }}>
                <Col grow>
                  <Txt v="small" w={600} size={16}>{label}</Txt>
                  <Txt v="cap" muted size={13}>{sub}</Txt>
                </Col>
              </Chip>
            ))}
          </Grid>
          <Txt v="lbl">When can you start?</Txt>
          <Grid cols={2} gap={8}>
            {STARTS.map((label) => (
              <Chip key={label} label={label} on={startChoiceOf(draft.availableFrom, today) === label} onPress={() => set('availableFrom', startDate(label, today))} center style={{ alignSelf: 'stretch' }} />
            ))}
          </Grid>
          <Txt v="lbl">Kind of job</Txt>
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
          <Input label="Full name, as on your ID card" value={draft.fullName} onChangeText={(text) => set('fullName', text)} testID="j1-name" />
          <Txt v="lbl">Gender</Txt>
          <Seg
            options={GENDERS.map(([label]) => label)}
            value={labelOf(GENDERS, draft.gender)}
            onChange={(label) => {
              const gender = valueOf(GENDERS, label);
              if (gender) set('gender', gender);
            }}
          />
        </>
      ) : null}

      {step === STEP.languages && options.data ? (
        <LanguagePicker values={draft.languagesSpoken} onChange={(next) => set('languagesSpoken', next)} />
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
              <Txt v="lbl">
                Your permission <Txt v="lbl" muted w={400}>{permissions.every((p) => p.required) ? '· all are needed' : '· needed, unless it says "if you want"'}</Txt>
              </Txt>
              <Txt v="small" muted>We use your details only for these things. Tick each one.</Txt>
              {permissions.map((p) => (
                <Tick key={p.key} on={ticks[p.key] === true} warn={p.required && ticks[p.key] !== true && tried} onPress={() => setTicks((cur) => ({ ...cur, [p.key]: cur[p.key] !== true }))}>
                  {p.text}
                </Tick>
              ))}
              {doc.consents.some((c) => permissionReading(c)) ? (
                <Card gap={6} testID="j1-english">
                  <Txt v="tiny" muted>This is the English text in your language, to help you read it. You agree to the English text.</Txt>
                  <Txt v="link" size={14} onPress={() => setEnglish((on) => !on)} testID="j1-english-toggle">{english ? 'Hide the English text' : 'See the English text'}</Txt>
                  {english ? doc.consents.map((c) => <Txt key={c.purpose} v="tiny">{`${c.title}: ${c.description}`}</Txt>) : null}
                </Card>
              ) : null}
              <Txt v="small" muted>You can take a permission back later. Call us, and it stops from then.</Txt>
              <Txt v="link" size={14} onPress={() => nav.go('X4Privacy')} testID="j1-privacy">Read the privacy notice</Txt>
              <Txt v="lbl">{"Laboura's rules"}</Txt>
              <LegalBox summaryHtml={doc.summaryHtml} bodyHtml={doc.bodyHtml} version={doc.version} testID="j1-legal" />
              <Tick on={ticks[TERMS_TICK] === true} warn={ticks[TERMS_TICK] !== true && tried} onPress={() => setTicks((cur) => ({ ...cur, [TERMS_TICK]: cur[TERMS_TICK] !== true }))}>
                {"I have read Laboura's terms: the fee, the refund and the rules."}
              </Tick>
            </>
          ) : null}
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
  listBox: { borderWidth: 1.5, borderColor: C.blueLine, borderRadius: 16, backgroundColor: C.white, overflow: 'hidden' },
  listRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 48, paddingVertical: 6, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.page, backgroundColor: C.white },
  chosen: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.blue, borderRadius: 999, paddingVertical: 9, paddingHorizontal: 14, maxWidth: '100%' },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: C.orange100 },
});

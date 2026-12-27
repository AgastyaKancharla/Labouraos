import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import type { errorText } from '@/api/errorText';
import { interestQueryKeys, nextPage, type AlmostJobs, type Interest, type JobsWaiting, type MatchNote, type PeopleCount, type PeopleWaiting, type SuitableJob, type SuitableJobsPage, type SuitablePeoplePage, type SuitablePerson } from '@/api/interest';
import { queryKeys } from '@/api/queryClient';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { fonts } from '@/theme';
import { asTyped, t2, t2Join } from '../i18n';
import { formatDayIst, formatShiftTime } from '../i18n/format';
import { useNav, type V2Params, type V2Route } from '../nav';
import { Pic, type PicName } from '../pictures';
import { Btn, C, Card, Col, Icon, Li, List, NOTE_FG, Note, Pill, Row, Tile, TileIcon, Txt, ic, tileFg, type Tone } from '../ui';
import { BUSINESS_KIND_WORDS } from './businessKinds';
import { payLine } from './bizParts';
import { plainError, wholeWords } from './jobSeekerForm';
import { Text } from '../words';

/**
 * What the connected Jobs, Job, People and Person screens share: is the feature on, the lists from
 * Laboura's server, "Interested" and taking it back, and plain words for all of it.
 *
 * Both sides only say Interested here, for free. What follows (times, the fees, the fixed interview) is in matchParts.tsx:
 * these screens never book, never show a phone number and never take a payment. The business is not named to a job
 * seeker before the interview is fixed, and a person shows with the first name only.
 */

type T = Parameters<typeof errorText>[0];
export type Side = 'job_seeker' | 'business';

// ------------------------------------------------------------------ is it switched on

/** GET /config `jobsAndPeople`. When the config itself cannot be read, the list is asked and answers for itself. */
export function useJobsAndPeople(): 'loading' | 'on' | 'off' {
  const api = useCustomerApi();
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  if (config.data) return config.data.jobsAndPeople === true ? 'on' : 'off';
  return config.isError ? 'on' : 'loading';
}

const NOT_FOUND_CODES: readonly string[] = ['PROFILE_NOT_FOUND', 'VACANCY_NOT_FOUND'];

/** 404 FEATURE_OFF, or a plain 404 from a server that does not have these calls yet. */
export function isFeatureOff(err: unknown): boolean {
  if (!isApiError(err)) return false;
  if (err.code === 'FEATURE_OFF' || err.code === 'NOT_IMPLEMENTED') return true;
  return err.status === 404 && !(err.code !== null && NOT_FOUND_CODES.includes(err.code));
}

// ------------------------------------------------------------------ the lists

function firstOfEach<R>(rows: R[], key: (row: R) => string): R[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const k = key(row);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** The jobs that suit the person, page by page. A job that moved to another page meanwhile shows once. */
export function useSuitableJobs(profileId: string, on: boolean) {
  const api = useCustomerApi();
  const list = useInfiniteQuery({
    queryKey: interestQueryKeys.jobs(profileId),
    queryFn: ({ pageParam }) => api.suitableJobs(profileId, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last: SuitableJobsPage) => nextPage(last, last.jobs.length),
    enabled: on && profileId !== '',
    refetchOnWindowFocus: true,
  });
  const first = list.data?.pages[0] ?? null;
  const jobs = firstOfEach(list.data?.pages.flatMap((page) => page.jobs) ?? [], (job) => job.id);
  return { list, first, jobs };
}

/** The people who suit one vacancy, page by page. */
export function useSuitablePeople(profileId: string, vacancyId: string, on: boolean) {
  const api = useCustomerApi();
  const list = useInfiniteQuery({
    queryKey: interestQueryKeys.people(profileId, vacancyId),
    queryFn: ({ pageParam }) => api.suitablePeople(profileId, vacancyId, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last: SuitablePeoplePage) => nextPage(last, last.people.length),
    enabled: on && profileId !== '' && vacancyId !== '',
  });
  const first = list.data?.pages[0] ?? null;
  const people = firstOfEach(list.data?.pages.flatMap((page) => page.people) ?? [], (person) => person.ref);
  return { list, first, people };
}

/** How many people each live vacancy has (counts only): for Home, Vacancies and the vacancy buttons of People. */
export function usePeopleCounts(profileId: string, on: boolean): PeopleCount[] | null {
  const api = useCustomerApi();
  const counts = useQuery({ queryKey: interestQueryKeys.counts(profileId), queryFn: () => api.peopleCounts(profileId), enabled: on && profileId !== '', staleTime: 60_000, retry: false, refetchOnWindowFocus: true });
  return counts.data ?? null;
}

interface MorePages {
  data?: { pages: readonly unknown[] };
  hasNextPage: boolean;
  isFetching: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  error: unknown;
  fetchNextPage: () => Promise<unknown>;
}

/** Opens the following pages while the wanted row is not found yet. True while it is still looking. */
export function useKeepLooking(list: MorePages, wanted: boolean): boolean {
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = list;
  const looking = wanted && hasNextPage && !isFetchNextPageError;
  // Counted too: a page that comes back at once never shows as "fetching" here, and the next one must still be asked for.
  const loaded = list.data?.pages.length ?? 0;
  useEffect(() => {
    if (looking && !isFetching) void fetchNextPage();
  }, [looking, isFetching, loaded, fetchNextPage]);
  return looking || (wanted && isFetching);
}

export function ShowMore({ list, label, testID }: { list: MorePages; label: string; testID: string }) {
  const { t } = useI18n();
  if (!list.hasNextPage) return null;
  return (
    <>
      {list.isFetchNextPageError ? <Note tone="bad">{listProblem(t, list.error)}</Note> : null}
      <Btn label={list.isFetchingNextPage ? 'Loading…' : label} variant="line" disabled={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()} testID={testID} />
    </>
  );
}

// ------------------------------------------------------------------ Interested, and taking it back

/** One answer at a time: a second tap while the first is on its way sends nothing. */
function useSendOnce() {
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const send = async (call: () => Promise<Interest>, saved: (interest: Interest) => void, refused: () => void) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      saved(await call());
    } catch (err) {
      setError(err);
      refused();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return { busy, error, send };
}

/** "Interested" on a job. `kept` is the job as last answered, so the outcome stays on screen when the list no longer has it. */
export function useJobInterest(profileId: string) {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { busy, error, send } = useSendOnce();
  const [kept, setKept] = useState<SuitableJob | null>(null);
  const queryKey = interestQueryKeys.jobs(profileId);
  const refresh = () => void client.invalidateQueries({ queryKey });
  const act = (job: SuitableJob, call: () => Promise<Interest>) =>
    send(
      call,
      (interest) => {
        setKept({ ...job, interest });
        client.setQueryData<InfiniteData<SuitableJobsPage, number>>(queryKey, (old) =>
          old ? { ...old, pages: old.pages.map((page) => ({ ...page, jobs: page.jobs.map((row) => (row.id === job.id ? { ...row, interest } : row)) })) } : old,
        );
        refresh();
      },
      () => {
        setKept(null);
        refresh();
      },
    );
  return {
    busy,
    error,
    kept,
    say: (job: SuitableJob) => void act(job, () => api.sayInterestedInJob(profileId, job.id)),
    takeBack: (job: SuitableJob) => void act(job, () => api.takeBackInterestInJob(profileId, job.id)),
  };
}

/** "Interested" in a person for one vacancy. */
export function usePersonInterest(profileId: string, vacancyId: string) {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { busy, error, send } = useSendOnce();
  const [kept, setKept] = useState<SuitablePerson | null>(null);
  const queryKey = interestQueryKeys.people(profileId, vacancyId);
  const refresh = () => void client.invalidateQueries({ queryKey });
  const act = (person: SuitablePerson, call: () => Promise<Interest>) =>
    send(
      call,
      (interest) => {
        setKept({ ...person, interest });
        client.setQueryData<InfiniteData<SuitablePeoplePage, number>>(queryKey, (old) =>
          old ? { ...old, pages: old.pages.map((page) => ({ ...page, people: page.people.map((row) => (row.ref === person.ref ? { ...row, interest } : row)) })) } : old,
        );
        refresh();
      },
      () => {
        setKept(null);
        refresh();
      },
    );
  return {
    busy,
    error,
    kept,
    say: (person: SuitablePerson) => void act(person, () => api.sayInterestedInPerson(profileId, vacancyId, person.ref)),
    takeBack: (person: SuitablePerson) => void act(person, () => api.takeBackInterestInPerson(profileId, vacancyId, person.ref)),
  };
}

// ------------------------------------------------------------------ refusals in plain words

/** Why a list did not load. The server's own wording is never shown. */
export function listProblem(t: T, err: unknown): string {
  if (isApiError(err) && !err.isNetworkError) {
    if (err.code === 'PROFILE_NOT_FOUND') return 'We could not find your profile. Talk to Laboura in Help.';
    if (err.code === 'VACANCY_NOT_FOUND') return 'We could not find this vacancy in your business.';
    if (err.code === 'NOT_ALLOWED') return 'Your account cannot open this. Talk to Laboura in Help.';
  }
  return plainError(t, err);
}

/** Why "Interested" (or taking it back) was not saved. */
export function interestProblem(t: T, err: unknown, side: Side): string {
  if (!isApiError(err) || err.isNetworkError) return plainError(t, err);
  const seeker = side === 'job_seeker';
  const gone = seeker ? 'This job does not suit your details any more, or it is taken. Your answer was not saved.' : 'This person does not suit this vacancy any more, or has another job. Your answer was not saved.';
  switch (err.code) {
    case 'SIGN_UP_NOT_FINISHED':
      return seeker ? 'Finish your sign-up first. Your answer was not saved.' : 'This person cannot take an interview yet. Your answer was not saved.';
    case 'NO_LONGER_SUITABLE':
      return gone;
    case 'ALREADY_BOTH':
      return "You both said yes already, so it cannot be taken back here. If you changed your mind, say no under Interviews.";
    case 'PROFILE_NOT_FOUND':
      return 'We could not find your profile. Talk to Laboura in Help.';
    case 'VACANCY_NOT_FOUND':
      return seeker ? gone : 'We could not find this vacancy in your business. Your answer was not saved.';
    case 'WORK_NOT_ADDED':
      return 'Add this work to your details first. Your answer was not saved.';
    case 'NOT_ALLOWED':
      return 'Your account cannot do this. Talk to Laboura in Help.';
    case null:
      break;
    default:
      if (err.status === 404 && err.code !== 'FEATURE_OFF') return gone;
  }
  if (isFeatureOff(err)) return 'Your answer was not saved. Talk to Laboura in Help and tell them what you want.';
  if (err.status === 409) return 'This cannot be done right now. Talk to Laboura in Help.';
  return plainError(t, err);
}

// ------------------------------------------------------------------ plain words for what the server sent

/** "pf_esi" → "Pf esi": a value this app has no words for, made readable. */
export function tidy(value: string): string {
  const text = value.replace(/_/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const SHORT_AREAS = /\b(btm|hsr|jp|rr|rt|hbr|itpl|mg|hal|aecs)\b/gi;

/** An area as people write it: "Btm" is BTM. */
export function areaWords(area: string | null): string | null {
  return area === null || area.trim() === '' ? null : tidy(area).replace(SHORT_AREAS, (short) => short.toUpperCase());
}

/** "sunday" → "Sunday", in the person's language. */
export function weeklyOffWords(day: string | null): string | null {
  return day === null || day.trim() === '' ? null : t2('Weekly off: {day}', { day: t2(tidy(day)) });
}

/** The shift by its name. Some shops typed the hours as the shift: then the hours are not said twice. */
export function shiftOnce(job: { shift: string | null; workingHours: string | null }): string | null {
  return job.shift !== null && job.workingHours !== null && !(job.shift in SHIFT_WORDS) ? null : shiftName(job.shift);
}

/** The kind of business; null when the server sends none, or only "other". */
export function businessKindWords(kind: string | null): string | null {
  return kind === null || kind === 'other' ? null : t2(BUSINESS_KIND_WORDS[kind] ?? tidy(kind));
}

const SHIFT_WORDS: Record<string, string> = { day: 'Day shift', night: 'Night shift', rotational: 'Changing shifts', any: 'Any shift' };

export function shiftName(shift: string | null): string | null {
  return shift === null ? null : t2(SHIFT_WORDS[shift] ?? tidy(shift));
}

/** "09:00-18:00" → "9:00 AM to 6:00 PM"; any other wording stays as it was sent. */
export function hoursWords(hours: string | null): string | null {
  if (hours === null) return null;
  const match = /^(\d{2}:\d{2})\s*(?:-|–|to)\s*(\d{2}:\d{2})$/i.exec(hours);
  return match?.[1] && match[2] ? t2('{from} to {to}', { from: formatShiftTime(match[1]), to: formatShiftTime(match[2]) }) : hours;
}

const EXTRA_WORDS: Record<string, string> = { food: 'Food', accommodation: 'Place to stay', transport: 'Transport', uniform: 'Uniform', overtime: 'Overtime', incentives: 'Incentives', pf_esi: 'PF and ESI' };

export function extraWords(extra: string): string {
  return t2(EXTRA_WORDS[extra] ?? tidy(extra));
}

export function distanceWords(km: number | null): string | null {
  if (km !== null && km < 1) return t2('Less than 1 km away');
  return km === null ? null : t2('{n} km away', { n: Math.round(km * 10) / 10 });
}

export function yearsWords(years: number | null): string | null {
  if (years === null) return null;
  return t2(years === 0 ? 'New to this work' : years === 1 ? '1 year of work' : '{n} years of work', { n: years });
}

export function jobTitle(job: SuitableJob): string {
  return t2Join([job.trade, job.roleTitle !== job.trade ? job.roleTitle : null], ' · ') || t2('Job');
}

export function jobPay(job: SuitableJob): string | null {
  return payLine({ salaryMinPaise: job.salaryMinPaise, salaryMaxPaise: job.salaryMaxPaise, salaryPeriod: 'monthly' });
}

/** "Asha, 27", or the first name alone. */
export function personTitle(person: SuitablePerson): string {
  const name = person.firstName ? asTyped(person.firstName) : t2('A person');
  return person.age === null ? name : `${name}, ${person.age}`;
}

/** Under the person's own jobs: open jobs of close work. One tap adds the work, and then Interested is possible. */
export function SimilarJobs({ jobs, card, testID }: { jobs: readonly SuitableJob[]; card: (job: SuitableJob) => ReactNode; testID: string }) {
  if (jobs.length === 0) return null;
  return (
    <Col gap={12}>
      <Col gap={2} >
        <View testID={testID}><Txt v="h2">Similar work you can do</Txt></View>
        <Txt v="small" muted>Add the work to say Interested. It is free.</Txt>
      </Col>
      {jobs.map((job) => (
        <Col key={job.id} gap={8}>
          {card(job)}
          <AddWorkButton trade={job.trade} testID={`${testID}-add-${job.id}`} />
        </Col>
      ))}
    </Col>
  );
}

/** Small, at the top of Home: the other side already said Interested and waits for an answer (owner, 28 Dec 2026). */
export function WaitsForYou({ pic, title, sub, onPress, testID }: { pic: PicName; title: string; sub: string; onPress: () => void; testID: string }) {
  return (
    <Card row onPress={onPress} style={styles.waits} testID={testID}>
      <Pic name={pic} size={40} tile={false} />
      <Col grow gap={1}>
        <Txt v="small" w={700}>{title}</Txt>
        <Txt v="tiny" muted>{sub}</Txt>
      </Col>
      <Icon d={ic.chev} size={20} color={C.amberText} sw={2.4} />
    </Card>
  );
}

const PILL: Record<Exclude<Interest, 'none'>, { words: string; tone: Tone }> = {
  you: { words: 'You are interested', tone: 'blue' },
  other_side: { words: 'They are interested', tone: 'orange' },
  both: { words: 'Both said yes', tone: 'green' },
};

/** `full`: in a narrow card, so the words go on a second line and are never cut. */
export function InterestPill({ interest, side = 'job_seeker', full = false }: { interest: Interest; side?: Side; full?: boolean }) {
  if (interest === 'none') return null;
  if (side === 'business' && interest === 'other_side') return <Pill tone="orange">Wants this job</Pill>;
  if (full) {
    const { words, tone } = PILL[interest];
    return (
      <Tile tone={tone} style={styles.fullPill}>
        <Text style={{ fontFamily: fonts.body700, fontSize: 13, color: tileFg(tone) }}>{t2(words)}</Text>
      </Tile>
    );
  }
  return <Pill tone={PILL[interest].tone}>{PILL[interest].words}</Pill>;
}

const STATE_WORDS: Record<Side, Record<Exclude<Interest, 'none'>, { title: string; body: string }>> = {
  job_seeker: {
    you: { title: 'You said you are interested', body: 'We told the business. If they also say yes, the next step shows under Interviews.' },
    other_side: { title: 'This business is interested in you', body: 'Tap Interested if you like this job. It is free.' },
    both: { title: 'Both said yes', body: 'The next step shows under Interviews.' },
  },
  business: {
    you: { title: 'You said you are interested', body: 'We told this person. If they also say yes, they show under Interviews.' },
    other_side: { title: 'This person wants this job', body: 'Tap Interested if you want to meet this person. It is free.' },
    both: { title: 'Both said yes', body: 'Pick the interview time under Interviews.' },
  },
};

/** Where the interest stands, as the server says it. */
export function InterestCard({ interest, side, testID }: { interest: Interest; side: Side; testID: string }) {
  if (interest === 'none') return null;
  const state = STATE_WORDS[side][interest];
  const good = interest !== 'other_side';
  return (
    <Card variant="focus" tone={interest === 'both' ? 'good' : interest === 'other_side' ? 'due' : undefined} testID={testID}>
      <View style={styles.stateIcon}>
        <Pic name={good ? 'done' : 'star'} size={52} tile={false} />
      </View>
      <Txt v="title" center>{state.title}</Txt>
      <Txt v="small" muted center>
        {state.body}
      </Txt>
    </Card>
  );
}

interface InterestButtonsProps {
  interest: Interest;
  /** False = "Interested" is not possible for this person now, so its button is not drawn. */
  canSay: boolean;
  busy: boolean;
  onSay: () => void;
  onTakeBack: () => void;
  testID: string;
}

/** "I'm interested" or "Take back my interest". After both said yes there is nothing left to press. */
export function InterestButtons({ interest, canSay, busy, onSay, onTakeBack, testID }: InterestButtonsProps) {
  if (interest === 'both') return null;
  if (interest === 'you') return <Btn label={busy ? 'Sending…' : 'Take back my interest'} variant="line" disabled={busy} onPress={onTakeBack} testID={`${testID}-take-back`} />;
  return canSay ? <Btn size="lg" label={busy ? 'Sending…' : "I'm interested"} disabled={busy} onPress={onSay} testID={`${testID}-interested`} /> : null;
}

export function ProblemLine({ text, testID }: { text: string; testID: string }) {
  return (
    <Note tone="bad">
      <Txt v="note" color={NOTE_FG.bad} testID={testID}>
        {text}
      </Txt>
    </Note>
  );
}

// ------------------------------------------------------------------ never a dead end (owner, 28 Dec 2026)

/** The ones that fit first, then the others in the same work. An older server marks nothing: all of them fit. */
export function splitFits<R extends { fits?: boolean }>(rows: readonly R[]): [R[], R[]] {
  return [rows.filter((row) => row.fits !== false), rows.filter((row) => row.fits === false)];
}

export const hasNote = (row: { notes?: MatchNote[] }, code: MatchNote['code']): boolean => row.notes?.some((note) => note.code === code) === true;

const oneDecimal = (km: number) => Math.round(km * 10) / 10;

/** One short line for one difference. A start date is not said to a job seeker: it never counts against them. */
export function noteWords(note: MatchNote, side: Side): string | null {
  const seeker = side === 'job_seeker';
  switch (note.code) {
    case 'distance':
      return seeker
        ? t2('{n} km away. You chose {limit}.', { n: oneDecimal(note.distanceKm), limit: wholeWords(note.limitKm) ?? t2('{n} km', { n: note.limitKm }) })
        : distanceWords(note.distanceKm);
    case 'pay':
      return seeker ? t2('Pays up to {pay}. You want {wanted}.', { pay: rupees(note.payUpToPaise), wanted: rupees(note.wantedPaise) }) : t2('Wants {amount}', { amount: rupees(note.wantedPaise) });
    case 'shift':
      return shiftName(note.shift);
    case 'start':
      return seeker ? null : t2('Can join from {date}', { date: formatDayIst(note.date) });
  }
}

/** The quiet tags under a job or a person outside what was asked. Never red, never "does not suit". */
export function NoteTags({ notes, side = 'job_seeker', testID }: { notes: readonly MatchNote[] | undefined; side?: Side; testID: string }) {
  const lines = (notes ?? []).flatMap((note) => noteWords(note, side) ?? []);
  if (lines.length === 0) return null;
  return (
    <View testID={testID}>
      <Row wrap gap={6}>
        {lines.map((line) => (
          <View key={line} style={styles.note}>
            <Text style={styles.noteText}>{line}</Text>
          </View>
        ))}
      </Row>
    </View>
  );
}

/** Above the open jobs of other works. `works`: what the person chose. */
export function otherWorkTitle(works: readonly string[]): string {
  return works.length > 0 ? t2('No {work} job today. Other jobs open now:', { work: t2Join(works.map((work) => t2(work))) }) : t2('No job in your work today. Other jobs open now:');
}

/** One tap: "Edit my details" opens with this work already chosen. */
export function AddWorkButton({ trade, size = 'sm', testID }: { trade: string; size?: 'sm' | 'lg'; testID: string }) {
  const nav = useNav();
  return <Btn label="Add this work" variant={size === 'lg' ? undefined : 'line'} size={size} onPress={() => nav.go('J2fSalaryNudge', { first: 'trades', add: trade })} testID={testID} />;
}

// ------------------------------------------------------------------ nothing to list: why, and what to do

/** The blue square with an icon, small at the start of a row and large on an empty page. */
function RowIcon({ d, size = 38, tone = 'blue' }: { d: string; size?: number; tone?: Tone }) {
  return <TileIcon d={d} tone={tone} size={size} />;
}

/** No list to look through (the feature is off): an honest empty state, with who does the looking and where the answers show. */
export function TeamLooks({ side, testID }: { side: Side; testID: string }) {
  const nav = useNav();
  const seeker = side === 'job_seeker';
  return (
    <>
      <Card style={styles.empty} testID={testID}>
        <RowIcon d={seeker ? ic.briefcase : ic.users} size={64} />
        <Txt v="h2" center>{seeker ? 'Jobs that suit you will show here' : 'People who suit you will show here'}</Txt>
        <Txt v="small" muted center>
          {seeker ? 'When a business wants to meet you, it shows under Interviews.' : 'We look for people for your vacancies. Fixed interviews show under Interviews.'}
        </Txt>
      </Card>
      <List>
        {seeker ? (
          <Li left={<RowIcon d={ic.cal} />} title="Interviews" sub="Your matches and interviews" chevron onPress={() => nav.go('J5Requests')} testID={`${testID}-offers`} />
        ) : (
          <Li left={<RowIcon d={ic.cal} />} title="Interviews" sub="People who said yes too" chevron onPress={() => nav.go('B5Hiring')} testID={`${testID}-hiring`} />
        )}
        <Li left={<RowIcon d={ic.help} />} title="Help" sub="Talk to Laboura" chevron last onPress={() => nav.go('X2Help')} testID={`${testID}-help`} />
      </List>
    </>
  );
}

interface WaitingWords {
  title: string;
  body: string;
  button: string;
  to: V2Route;
  /** The icon beside the words; a lock when nothing better fits. */
  icon?: string;
}

const TALK = { button: 'Talk to Laboura', to: 'X2Help' } as const;

const JOBS_WAITING_WORDS: Record<JobsWaiting, WaitingWords> = {
  consent: { title: 'Your permission is needed first', body: 'Laboura needs your permission before it can match you with jobs. Give it here: it takes a minute.', button: 'Give my permission', to: 'J9Verify', icon: ic.shield },
  details: { title: 'Some of your details are missing', body: 'Laboura needs your work, your area and how far you can travel. Add them under Edit my details.', button: 'Edit my details', to: 'J2fSalaryNudge', icon: ic.user },
  placed: { title: 'You have a job', body: 'Other jobs do not show here while you have a job from Laboura.', button: 'See my jobs', to: 'J7MyJobs', icon: ic.briefcase },
  offer_open: { title: 'Your interview comes first', body: 'Other jobs do not show here while an offer is waiting for your answer or an interview is booked.', button: 'See interview offers', to: 'J5Requests', icon: ic.cal },
  paused: { title: 'Jobs are not showing for you right now', body: 'Talk to Laboura to know why and what to do next.', ...TALK },
  other: { title: 'Jobs are not showing for you right now', body: 'Talk to Laboura to know why and what to do next.', ...TALK },
};

const PEOPLE_WAITING_WORDS: Record<PeopleWaiting, WaitingWords> = {
  not_confirmed: { title: 'This vacancy is not live yet', body: 'No one can see it. Make it live to find people.', button: 'Make it live', to: 'B8Setup' },
  not_approved: { title: 'People are not showing for this vacancy right now', body: 'See what is left under Vacancies, or talk to Laboura in Help.', button: 'See my vacancies', to: 'B8Setup' },
  // An older server still asks for a fee before it shows people. The owner's rule is that looking is free, so no page asks for it.
  fee_due: { title: 'People are not showing for this vacancy right now', body: 'Talk to Laboura in Help to know what is left for this vacancy.', ...TALK },
  paused: { title: 'People are not showing for your business right now', body: 'Your business is on hold. Talk to Laboura to know why and what to do next.', ...TALK },
  full: { title: 'This vacancy is full', body: 'It has the people it needs for now, so no more people show here.', button: 'See my vacancies', to: 'B8Setup' },
  closed: { title: 'This vacancy is closed', body: 'People show only for a live vacancy.', button: 'See my vacancies', to: 'B8Setup' },
  other: { title: 'People are not showing for this vacancy right now', body: 'Talk to Laboura to know why and what to do next.', ...TALK },
};

function WaitingCard({ words, params, testID }: { words: WaitingWords; params?: V2Params; testID: string }) {
  const nav = useNav();
  return (
    <Card variant="focus" tone="due" gap={12} testID={testID}>
      <Row gap={12} align="flex-start">
        <RowIcon d={words.icon ?? ic.lock} size={44} tone="orange" />
        <Col grow gap={4}>
          <Txt v="h2">{words.title}</Txt>
          <Txt v="small" muted>
            {words.body}
          </Txt>
        </Col>
      </Row>
      <Btn label={words.button} onPress={() => nav.go(words.to, params)} testID={`${testID}-next`} />
    </Card>
  );
}

const ALMOST_BUTTONS: Record<AlmostJobs['reason'], { label: string; first: string }> = {
  pay: { label: 'Change my pay', first: 'minSalary' },
  distance: { label: 'Change how far I travel', first: 'travelDistanceKm' },
  shift: { label: 'Change my shift', first: 'shiftPreference' },
};

function almostWords(almost: AlmostJobs): string {
  const one = almost.jobs === 1;
  const n = almost.jobs;
  if (almost.reason === 'pay') {
    const pay = rupees(almost.payUpToPaise ?? 0);
    return one ? t2('1 job near you in your work pays up to {pay} a month. You asked for more.', { pay }) : t2('{n} jobs near you in your work pay up to {pay} a month. You asked for more.', { n, pay });
  }
  if (almost.reason === 'distance') {
    const km = almost.nearestKm ?? 0;
    return one ? t2('1 job in your work is {km} km away. That is further than you said you can travel.', { km }) : t2('{n} jobs in your work are further than you said you can travel. The nearest is {km} km away.', { n, km });
  }
  return one ? t2('1 job near you in your work has another shift.') : t2('{n} jobs near you in your work have another shift.', { n });
}

/** Under an empty job list: the open jobs one answer of the person keeps away, and the button to change that answer. */
export function AlmostCards({ almost, testID }: { almost: readonly AlmostJobs[]; testID: string }) {
  const nav = useNav();
  return (
    <>
      {almost.map((row) => (
        <Card key={row.reason} variant="focus" tone="due" gap={10} testID={`${testID}-${row.reason}`}>
          <Txt v="small" w={600}>{almostWords(row)}</Txt>
          <Btn label={ALMOST_BUTTONS[row.reason].label} size="sm" onPress={() => nav.go('J2fSalaryNudge', { first: ALMOST_BUTTONS[row.reason].first })} testID={`${testID}-${row.reason}-change`} />
        </Card>
      ))}
    </>
  );
}

export function JobsWaitingCard({ waiting, testID }: { waiting: JobsWaiting; testID: string }) {
  return <WaitingCard words={JOBS_WAITING_WORDS[waiting]} testID={testID} />;
}

export function PeopleWaitingCard({ waiting, testID }: { waiting: PeopleWaiting; testID: string }) {
  return (
    <WaitingCard words={PEOPLE_WAITING_WORDS[waiting]} params={waiting === 'not_confirmed' ? { open: '1' } : undefined} testID={testID} />
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', paddingVertical: 28, paddingHorizontal: 20 },
  fullPill: { width: 'auto', height: 'auto', alignSelf: 'flex-start', borderRadius: 13, paddingVertical: 4, paddingHorizontal: 9 },
  stateIcon: { alignSelf: 'center' },
  waits: { backgroundColor: C.tintDue, paddingVertical: 10, paddingHorizontal: 12 },
  note: { maxWidth: '100%', borderRadius: 13, paddingVertical: 4, paddingHorizontal: 10, backgroundColor: '#E8EDF6' },
  noteText: { fontFamily: fonts.body600, fontSize: 13.5, color: C.greyDark },
});

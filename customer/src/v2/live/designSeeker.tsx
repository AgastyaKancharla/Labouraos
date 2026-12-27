import { type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { SuitableJob } from '@/api/interest';
import type { Match } from '@/api/meetings';
import { queryKeys } from '@/api/queryClient';
import type { InterviewType, JobSeekerHome, Journey, ProfileDetails, TradeYears } from '@/api/types';
import { rupees } from '@/lib/money';
import { useNow } from '@/lib/useNow';
import { defaultPushApi, type InboxMessage } from '@/push/pushApi';
import { INBOX_QUERY_KEY } from '@/push/unread';
import { callUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { asTyped, t2, t2Join } from '../i18n';
import { formatDateKey, formatDayIst, formatTimeIst } from '../i18n/format';
import { useNav } from '../nav';
import { Board, BoardTop, Label, Name, Numbers, Word, type BoardTone } from '../board';
import { Between, Btn, C, Col, Hero, Pill, Row, Sec, Step, Txt, ic } from '../ui';
import { amountText } from './accountParts';
import { Face } from './designBusiness';
import { RealMap } from './RealMap';
import { alertText } from './alertText';
import { payLine } from './bizParts';
import { InterestPill, businessKindWords, distanceWords, extraWords, jobPay, jobTitle, shiftName } from './interestParts';
import { addressOf, businessOf, interviewKind, leftWords, newestFirst } from './journeyParts';
import { mapUrl } from './matchParts';

/**
 * The drawing of the connected Home, Jobs, Job and Me screens of a job seeker in the Wanted Board look: a job is a
 * painted board, what needs an answer is a navy plate, the person's own details are their name board.
 * Every value comes from Laboura's server; a piece whose value did not come is not drawn.
 */

// ------------------------------------------------------------------ small phones and large letters

/** Two columns do not fit: a narrow phone, or letters made larger in the phone's settings. */
export function useNarrow(): boolean {
  const { width, fontScale } = useWindowDimensions();
  return width / (fontScale || 1) < 340;
}

/** Nothing to show yet: what is empty and what will come here. Words only: calm, never an error. */
export function Calm({ title, body, testID, children }: { title: string; body?: string | null; testID?: string; children?: ReactNode }) {
  return (
    <Col gap={6} style={styles.calm} testID={testID}>
      <Txt v="title" size={24}>{title}</Txt>
      {body ? <Txt muted>{body}</Txt> : null}
      {children}
    </Col>
  );
}

// ------------------------------------------------------------------ what the person saved (GET …/details)

/** The person's saved details, the same answer "Me" and "Edit my details" read. When it fails, what needs it is left out. */
export function useSeekerDetails(profileId: string): ProfileDetails | undefined {
  const api = useCustomerApi();
  return useQuery({ queryKey: ['details', profileId], queryFn: () => api.profileDetails(profileId), enabled: profileId !== '' }).data;
}

export interface SeekerFacts {
  name: string | null;
  /** The names of the work, as the server keeps them. */
  trades: string[];
  /** "Cook · 5 years, Kitchen helper · new". */
  work: string | null;
  area: string | null;
  travelKm: number | null;
  /** The lowest pay he takes, for a month; null when it is for a day or not saved. */
  monthPaise: number | null;
  /** "₹18,000 to ₹22,000 a month". */
  pay: string | null;
  /** day, night, rotational or any. */
  shift: string | null;
  jobType: string | null;
  languages: string | null;
}

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
const count = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null);
const JOB_TYPE_WORDS: Record<string, string> = { full_time: 'Full time', part_time: 'Part time', live_in: 'Stay at the workplace' };

/** Only what the server sent; a detail the person never gave is null. */
export function seekerFacts(details: ProfileDetails | undefined): SeekerFacts {
  const values = details?.values ?? {};
  const rows = Array.isArray(values.trades) ? (values.trades as (string | TradeYears)[]) : [];
  const trades = rows.flatMap((row) => {
    if (typeof row !== 'object' || row === null || typeof row.trade !== 'string') return [];
    const name = row.trade === 'other' ? text(row.otherName) : text(row.trade);
    const years = typeof row.years === 'number' ? row.years : null;
    return name === null ? [] : [{ name, years }];
  });
  const work = trades.map(({ name, years }) => (years === null ? t2(name) : `${t2(name)} · ${t2(years === 0 ? 'new' : years === 1 ? '1 year' : '{n} years', { n: years })}`)).join(', ');
  const low = count(values.minSalary);
  const daily = values.salaryPeriod === 'daily';
  const shift = text(values.shiftPreference);
  const type = text(values.jobType);
  const spoken = Array.isArray(values.spokenLanguages) ? (values.spokenLanguages as unknown[]).filter((x): x is string => typeof x === 'string') : [];
  return {
    name: text(values.name),
    trades: trades.map((row) => row.name),
    work: work || null,
    area: text(values.locality),
    travelKm: count(values.travelDistanceKm),
    monthPaise: daily ? null : low,
    pay: payLine({ salaryMinPaise: low, salaryMaxPaise: count(values.maxSalary), salaryPeriod: daily ? 'daily' : 'monthly' }),
    shift,
    jobType: type !== null && JOB_TYPE_WORDS[type] ? t2(JOB_TYPE_WORDS[type]) : null,
    languages: spoken.length > 0 ? t2Join(spoken) : null,
  };
}

// ------------------------------------------------------------------ the person's own name board

interface SeekerBoardProps {
  name: string;
  code: string | null;
  facts: SeekerFacts;
  /** Under the name: the masked mobile number. */
  under?: string | null;
  /** Where the checks stand, in the app's language: only what the server says is done. Empty: nothing is. */
  state: string;
  photoUrl?: string | null;
  onPress: () => void;
  testID: string;
}

/** The words for where the ID check stands. Only the server's own check says "VERIFIED". */
export function idWords(verified: boolean, checking: boolean): string {
  return verified ? 'VERIFIED' : checking ? 'ID being checked' : 'Not verified yet';
}

/** The person's own board: the name painted big, the work, the area and where the ID check stands. Tapping it changes the details. */
export function SeekerBoard({ name, code, facts, under, state, photoUrl, onPress, testID }: SeekerBoardProps) {
  const where = facts.area && facts.travelKm ? t2('{area} · up to {n} km away', { area: facts.area, n: facts.travelKm }) : facts.area;
  const id = code ? t2('ID {code}', { code }) : null;
  return (
    <Board onPress={onPress} accessibilityLabel={[name, facts.work, where, under, id, state, t2('Edit my details')].filter(Boolean).join('. ')} testID={testID}>
      <BoardTop label="Job seeker" right={id ? <Label>{id}</Label> : undefined} />
      <Row gap={12} align="flex-start" style={{ marginTop: 8 }}>
        <View style={{ flex: 1 }}>
          <Word size={56} room={photoUrl ? 190 : undefined} testID="j8-name">{asTyped(name)}</Word>
        </View>
        <Face photoUrl={photoUrl} />
      </Row>
      {facts.work ? <Txt w={600} style={{ marginTop: 6 }}>{facts.work}</Txt> : null}
      {where ? <Txt>{asTyped(where)}</Txt> : null}
      {under ? <Txt>{under}</Txt> : null}
      {state ? <Txt>{state}</Txt> : null}
      <Txt v="link" style={{ marginTop: 10 }}>Edit my details</Txt>
    </Board>
  );
}

// ------------------------------------------------------------------ what needs an answer

interface NewsPlateProps {
  /** The tag above the title. */
  pill?: string;
  /** Red: the profile is stopped. */
  stopped?: boolean;
  /** Nothing to do for the person: plain words on the page, no plate. */
  calm?: boolean;
  /** On the right of the tag: how long there is. */
  when?: string | null;
  title: string;
  /** The job it is about. */
  about?: string | null;
  body: string | null;
  /** What is done already. */
  done?: readonly string[];
  button?: { label: string; onPress: () => void; testID: string } | null;
  /** This plate has the page's one gold button. */
  main?: boolean;
  testID: string;
}

/** What is going on now and the one thing to do next: a navy plate with its button. What only waits is plain words. */
export function NewsPlate({ pill, stopped = false, calm = false, when, title, about, body, done = [], button, main = true, testID }: NewsPlateProps) {
  const ticks = done.length > 0 ? (
    <Row wrap gap={6}>
      {done.map((word) => <Pill key={word} tone="green">{word}</Pill>)}
    </Row>
  ) : null;
  if (calm) {
    return (
      <Calm title={title} body={body} testID={testID}>
        {about ? <Txt w={600}>{about}</Txt> : null}
        {ticks}
        {button ? <Btn label={button.label} variant="ghost" onPress={button.onPress} style={styles.bare} testID={button.testID} /> : null}
      </Calm>
    );
  }
  return (
    <Hero gap={8} testID={testID}>
      {pill || when ? (
        <Between style={styles.wrap}>
          {pill ? <Pill tone={stopped ? 'red' : 'orange'}>{pill}</Pill> : <View />}
          {when ? <Txt v="tiny" w={600}>{when}</Txt> : null}
        </Between>
      ) : null}
      <Name size={36}>{t2(title)}</Name>
      {about ? <Txt w={600}>{about}</Txt> : null}
      {body ? <Txt muted>{body}</Txt> : null}
      {ticks}
      {button ? <Btn label={button.label} variant={main ? 'primary' : 'line'} onPress={button.onPress} style={{ marginTop: 4 }} testID={button.testID} /> : null}
    </Hero>
  );
}

// ------------------------------------------------------------------ the next interview

export interface NextMeeting {
  startsAt: string;
  trade: string | null;
  /** Null while the server has fixed the time but not sent the place yet. */
  businessName: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  interviewType: InterviewType | null;
}

/** The fixed interview of a match, or the one Home itself reports; null when there is none. */
export function nextMeeting(home: JobSeekerHome, fixed: Match | null): NextMeeting | null {
  if (fixed?.meeting?.startsAt) {
    const p = fixed.place;
    return { startsAt: fixed.meeting.startsAt, trade: fixed.job.trade || null, businessName: p?.name ?? null, address: p?.address ?? p?.area ?? null, latitude: p?.latitude ?? null, longitude: p?.longitude ?? null, interviewType: null };
  }
  const iv = home.interview;
  if (!iv) return null;
  return { startsAt: iv.startsAt, trade: iv.trade ?? null, businessName: iv.businessName, address: iv.address || null, latitude: iv.latitude, longitude: iv.longitude, interviewType: iv.interviewType ?? null };
}

/** The fixed interview as a board: its day, its time painted big, the job and the place. Under it the map, the way there and Laboura's own number. */
export function NextInterview({ meeting, main = false, onAll, onOpen, testID }: { meeting: NextMeeting; main?: boolean; onAll: () => void; onOpen: () => void; testID: string }) {
  const now = useNow();
  const phone = useSupport().phone;
  const byPhone = meeting.interviewType === 'phone';
  const pin = !byPhone && meeting.latitude !== null && meeting.longitude !== null ? { latitude: meeting.latitude, longitude: meeting.longitude } : null;
  const map = byPhone ? null : mapUrl({ name: meeting.businessName ?? '', address: meeting.address, area: null, contactPerson: null, latitude: meeting.latitude, longitude: meeting.longitude });
  const left = leftWords(meeting.startsAt, now);
  const kind = interviewKind(meeting);
  const what = [meeting.trade ? t2(meeting.trade) : null, meeting.businessName ? asTyped(meeting.businessName) : null].filter(Boolean).join(' · ');
  return (
    <>
      <Sec title="Next interview" link={t2('All')} onLink={onAll} />
      <View style={{ gap: 10 }} testID={testID}>
        <Board onPress={onOpen} testID={`${testID}-open`}>
          <BoardTop label="Interview fixed" right={<Label>{formatDayIst(meeting.startsAt)}</Label>} />
          <Word size={76} style={{ marginTop: 6 }}>{formatTimeIst(meeting.startsAt)}</Word>
          <Txt v="h2" style={{ marginTop: 4 }}>{what || 'Your interview is booked'}</Txt>
          {meeting.address ? <Txt>{asTyped(meeting.address)}</Txt> : null}
          {left || kind ? <Txt w={600} style={{ marginTop: 2 }}>{[left, kind].filter(Boolean).join(' · ')}</Txt> : null}
          <Txt v="link" style={{ marginTop: 10 }}>See your interview</Txt>
        </Board>
        {pin ? (
          <View style={styles.map} testID={`${testID}-pin`}>
            <RealMap at={pin} height={140} label={t2('Map of {area}', { area: meeting.businessName ?? '' })} />
          </View>
        ) : null}
        {map ? <Btn variant={main ? 'primary' : 'line'} d={ic.pin} label="Directions" onPress={() => openUrl(map)} testID={`${testID}-map`} /> : null}
        {phone ? <Btn variant="ghost" label="Call Laboura" onPress={() => openUrl(callUrl(phone))} testID={`${testID}-call`} /> : null}
        <Txt v="tiny" muted>If you cannot go, tell Laboura before the interview starts. Missing it without telling us counts as a warning.</Txt>
      </View>
    </>
  );
}

// ------------------------------------------------------------------ "Latest"

/**
 * Kept to the Alerts page: Home has no sign-up reminders and no promotions, and the server's words for these two still
 * tell of the older 30-day promise.
 */
const NOT_ON_HOME: readonly string[] = ['signup_reminder', 'promotion', 'payment_confirmed', 'guarantee_countdown'];

/** How many alerts are asked for, and how many show. */
const ASKED = 10;
const SHOWN = 3;

/** The newest alerts about this job seeker (GET /me/inbox), and how many are not read. Null: not answered, or it failed. */
export function useLatest(profileId: string): { items: InboxMessage[]; unread: number } | null {
  const inbox = useQuery({ queryKey: [...INBOX_QUERY_KEY, 'home'], queryFn: () => defaultPushApi().inbox(null, ASKED), staleTime: 60_000, enabled: profileId !== '' });
  if (!inbox.data) return null;
  const mine = inbox.data.items.filter((m) => (m.profileId === null || m.profileId === profileId) && !NOT_ON_HOME.includes(m.kind));
  return { items: mine.slice(0, SHOWN), unread: inbox.data.unreadCount };
}

/** "9:12 AM" for today, "Mon 9 Nov" for another day; empty when the server sent no usable time. */
export function shortTime(iso: string, now: number): string {
  if (Number.isNaN(new Date(iso).getTime())) return '';
  const day = formatDayIst(iso);
  return day === formatDayIst(now) && Math.abs(now - Date.parse(iso)) < 2 * 86_400_000 ? formatTimeIst(iso) : day;
}

export function Latest({ items, onAll }: { items: InboxMessage[]; onAll: () => void }) {
  const now = useNow();
  // This part shows once there is news.
  if (items.length === 0) return null;
  return (
    <>
      <Sec title="Latest" link={t2('All')} onLink={onAll} />
      <Pressable onPress={onAll} accessibilityRole="button" style={styles.rows} testID="j2-latest">
        {items.map((m) => (
          <View key={m.id} style={styles.news}>
            <Between align="flex-start">
              <Txt w={m.readAt ? 600 : 700} style={{ flex: 1 }}>{alertText(m.title)}</Txt>
              <Txt v="tiny" muted>{shortTime(m.createdAt, now)}</Txt>
            </Between>
            <Txt v="tiny" muted>{alertText(m.body)}</Txt>
          </View>
        ))}
      </Pressable>
    </>
  );
}

// ------------------------------------------------------------------ a job was found

export interface JobFound {
  trade: string | null;
  business: string | null;
  joiningDate: string | null;
  salaryPaise: number | null;
  /** Google Maps to the workplace, from the pin or the address. */
  map: string | null;
}

/** What the journey says about the job he got: the newest "joined" and the newest "selected". */
export function jobFound(journey: Journey | undefined): JobFound {
  const steps = newestFirst(journey?.entries ?? []);
  const joined = steps.find((e) => e.kind === 'joined') ?? null;
  const selected = steps.find((e) => e.kind === 'interview_done' && e.result === 'selected') ?? null;
  const at = joined ?? selected;
  return {
    trade: joined?.trade ?? selected?.trade ?? null,
    business: at ? businessOf(at) : null,
    joiningDate: joined?.joiningDate ?? selected?.joiningDate ?? null,
    salaryPaise: joined?.selectedSalaryPaise ?? selected?.selectedSalaryPaise ?? null,
    map: at ? mapUrl({ name: '', address: addressOf(at), area: null, contactPerson: null, latitude: at.latitude, longitude: at.longitude }) : null,
  };
}

/** The board once the server says he has a job. The details come from his journey; without it the board still stands. */
export function JobFoundHero({ profileId }: { profileId: string }) {
  const nav = useNav();
  const api = useCustomerApi();
  const journey = useQuery({ queryKey: queryKeys.journey(profileId), queryFn: () => api.journey(profileId), enabled: profileId !== '' });
  const job = jobFound(journey.data);
  const { map } = job;
  const numbers = [
    ...(job.joiningDate ? [{ n: formatDayIst(job.joiningDate), under: 'Joining day' }] : []),
    ...(job.salaryPaise ? [{ n: rupees(job.salaryPaise), under: 'Salary' }] : []),
  ];
  return (
    <View style={{ gap: 10 }} testID="j2-joined">
      <Board>
        <BoardTop label="You got the job" />
        <Word size={job.trade ? 98 : 50} style={{ marginTop: 6 }}>{t2(job.trade ?? 'You have a job')}</Word>
        {job.business ? <Txt v="h2">{asTyped(job.business)}</Txt> : null}
        {numbers.length > 0 ? <Numbers items={numbers} style={{ marginTop: 8 }} /> : null}
        <Txt style={{ marginTop: 8 }}>If something is wrong at work, talk to Laboura in Help.</Txt>
      </Board>
      {map ? <Btn variant="line" d={ic.pin} label="Directions to work" onPress={() => openUrl(map)} testID="j2-joined-map" /> : null}
      <Btn variant="line" label="See my jobs" onPress={() => nav.go('J7MyJobs')} testID="j2-joined-jobs" />
    </View>
  );
}

// ------------------------------------------------------------------ a refund

/** Where a refund stands, as the server says it: due, with the finance team, paid, or not owed. */
export function RefundPart({ refund }: { refund: NonNullable<JobSeekerHome['refund']> }) {
  const nav = useNav();
  const amount = amountText(refund.amountPaise);
  if (refund.status === 'not_eligible') {
    return (
      <Calm title="No refund is due" body="Talk to Laboura in Help if you want to know why." testID="j2-refund">
        <Btn label="Talk to Laboura" variant="ghost" onPress={() => nav.go('X2Help')} style={styles.bare} testID="j2-refund-help" />
      </Calm>
    );
  }
  const paid = refund.status === 'paid';
  const sending = refund.status === 'with_finance';
  return (
    <View style={{ gap: 14 }} testID="j2-refund">
      <Hero gap={8}>
        <Label>Refund</Label>
        <Name size={36}>{t2(paid ? 'Your {amount} is paid back' : 'Your {amount} is coming back', { amount })}</Name>
        <Txt muted>{paid ? 'Look for it in your bank or UPI app.' : 'We check once, then our finance team sends it to you.'}</Txt>
        <Btn variant="line" label="My payments" onPress={() => nav.go('Q1Payment')} style={{ marginTop: 4 }} testID="j2-refund-payments" />
      </Hero>
      <View testID="j2-refund-steps">
        <Step color={C.green} title="Your refund is due" sub={refund.dueOn ? formatDateKey(refund.dueOn.slice(0, 10)) : undefined} />
        <Step color={paid ? C.green : sending ? C.blue : C.unlit} muted={!paid && !sending} title="Our finance team sends it" />
        <Step color={paid ? C.green : C.unlit} muted={!paid} last title="Paid back" sub={paid ? (refund.upiRef ? t2('UPI reference {ref}', { ref: refund.upiRef }) : undefined) : 'You will see the UPI reference here.'} />
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ jobs

/** "₹15,000–18,000", or one amount; null when the server sent no pay. */
export function payRange(job: Pick<SuitableJob, 'salaryMinPaise' | 'salaryMaxPaise'>): string | null {
  const low = job.salaryMinPaise || job.salaryMaxPaise;
  const high = job.salaryMaxPaise || job.salaryMinPaise;
  if (!low || !high) return null;
  return low === high ? rupees(low) : `${rupees(low)}–${rupees(high).slice(1)}`;
}

interface JobBoardProps {
  job: SuitableJob;
  /** The first job of Home and the job's own page: the trade painted as big as the board allows. */
  big?: boolean;
  tone?: BoardTone;
  /** The width it has in a row of boards. */
  width?: number;
  /** Only the work, the pay and the place: the page under it lists the rest. */
  brief?: boolean;
  onOpen?: () => void;
  testID?: string;
  /** Under the facts, inside the board: the button and its line. */
  children?: ReactNode;
}

/** One job, the same everywhere: a WANTED board with the work painted on it, the pay, the kind of place and how far it is. */
export function JobBoard({ job, big = false, tone = 'blue', width, brief = false, onOpen, testID, children }: JobBoardProps) {
  const where = [businessKindWords(job.businessKind), job.area ? asTyped(job.area) : null].filter(Boolean).join(' · ');
  // In a row of boards there is room for the amounts only; the head over the row says they are for a month.
  const low = job.salaryMinPaise || job.salaryMaxPaise;
  const high = job.salaryMaxPaise || job.salaryMinPaise;
  const pay = !width ? jobPay(job) : !low || !high ? null : low === high ? rupees(low) : t2('{from} to {to}', { from: rupees(low), to: rupees(high) });
  const more = brief ? '' : [distanceWords(job.distanceKm), shiftName(job.shift), ...job.extras.map(extraWords)].filter(Boolean).join(' · ');
  const role = job.roleTitle && job.roleTitle !== job.trade ? t2(job.roleTitle) : null;
  return (
    <Board tone={tone} small={!big} onPress={onOpen} accessibilityLabel={onOpen ? [jobTitle(job), jobPay(job), where, more].filter(Boolean).join('. ') : undefined} style={width ? { width } : null} testID={testID}>
      {job.interest === 'none' ? <BoardTop label="Wanted" /> : <InterestPill interest={job.interest} />}
      <Word tone={tone} size={big ? 98 : width ? 44 : 56} room={width ? width - 36 : undefined} style={{ marginTop: big ? 8 : 4 }}>{t2(job.trade || 'Job')}</Word>
      {role ? <Txt w={700}>{role}</Txt> : null}
      {pay ? <Txt v={big ? 'big' : 'money'} fit={big} style={{ marginTop: 4 }}>{pay}</Txt> : null}
      {where ? <Txt w={600} style={{ marginTop: 4 }}>{where}</Txt> : null}
      {more ? <Txt>{more}</Txt> : null}
      {children}
    </Board>
  );
}

/** More jobs side by side, white and navy in turn: the next one looks in from the right. */
export function JobRow({ jobs, onOpen }: { jobs: readonly SuitableJob[]; onOpen: (job: SuitableJob) => void }) {
  const { width, fontScale } = useWindowDimensions();
  const one = Math.min(Math.min(width, 480) - 76, Math.round(228 * Math.min(fontScale || 1, 1.3)));
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={one + 10} decelerationRate="fast" style={styles.bleed} contentContainerStyle={styles.row}>
      {jobs.map((job, i) => (
        <JobBoard key={job.id} job={job} tone={i % 2 === 0 ? 'white' : 'navy'} width={one} onOpen={() => onOpen(job)} testID={`j2-job-${job.id}`} />
      ))}
    </ScrollView>
  );
}

/** Why a job suits the person: only what is true when the job is held next to his own saved details. */
export function fitLines(job: SuitableJob, facts: SeekerFacts): string[] {
  const top = job.salaryMaxPaise ?? job.salaryMinPaise;
  const same = facts.trades.some((trade) => trade.toLowerCase() === job.trade.toLowerCase());
  return [
    same ? t2('This is your work: {work}', { work: t2(job.trade) }) : null,
    paysEnough(job, facts) && top !== null && facts.monthPaise !== null ? t2('It can pay the {amount} a month you want', { amount: rupees(facts.monthPaise) }) : null,
    job.distanceKm !== null && facts.travelKm !== null && job.distanceKm <= facts.travelKm ? t2('It is within the {n} km you can go', { n: facts.travelKm }) : null,
    job.shift !== null && job.shift !== 'any' && job.shift === facts.shift ? t2('It is the shift you want') : null,
  ].filter((line): line is string => line !== null);
}

/** The top of the job's pay reaches the lowest pay the person takes. */
export function paysEnough(job: SuitableJob, facts: SeekerFacts): boolean {
  const top = job.salaryMaxPaise ?? job.salaryMinPaise;
  return top !== null && facts.monthPaise !== null && top >= facts.monthPaise;
}

const styles = StyleSheet.create({
  wrap: { flexWrap: 'wrap' },
  calm: { paddingVertical: 8 },
  bare: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  bleed: { marginHorizontal: -16 },
  row: { gap: 10, paddingHorizontal: 16, alignItems: 'stretch' },
  rows: { borderTopWidth: 2, borderTopColor: C.navy },
  news: { paddingVertical: 12, gap: 2, borderBottomWidth: 1.5, borderBottomColor: C.line },
  map: { borderWidth: 2, borderColor: C.navy, borderRadius: 3, overflow: 'hidden' },
});

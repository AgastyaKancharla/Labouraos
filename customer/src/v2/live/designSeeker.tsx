import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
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
import { fonts } from '@/theme';
import { asTyped, t2, t2Join } from '../i18n';
import { formatDateKey, formatDayIst, formatTimeIst } from '../i18n/format';
import { useNav } from '../nav';
import { Avatar, Between, Btn, C, Card, Col, Glass, Grid, Hero, Icon, Logo, Pill, Row, Sec, Step, Tile, Txt, ic, tall, tileFg, type Tone } from '../ui';
import { amountText } from './accountParts';
import { RealMap } from './RealMap';
import { alertText } from './alertText';
import { payLine } from './bizParts';
import { InterestPill, businessKindWords, distanceWords, extraWords, jobTitle, shiftName } from './interestParts';
import { addressOf, businessOf, interviewKind, leftWords, newestFirst, whenIst } from './journeyParts';
import { mapUrl } from './matchParts';

/**
 * The drawing of the connected Home, Jobs and Job screens of a job seeker, block for block as in the approved design
 * (J2Home, J3Jobs, J4Job). Every value comes from Laboura's server; a piece whose value did not come is not drawn.
 */

// ------------------------------------------------------------------ small phones and large letters

/** Two columns do not fit: a narrow phone, or letters made larger in the phone's settings. */
export function useNarrow(): boolean {
  const { width, fontScale } = useWindowDimensions();
  return width / (fontScale || 1) < 340;
}

/** The design's two columns; one under the other where two do not fit. */
export function Pairs({ children, gap = 10 }: { children?: ReactNode; gap?: number }) {
  return useNarrow() ? <Col gap={gap}>{children}</Col> : <Grid cols={2} gap={gap}>{children}</Grid>;
}

/** The coloured square with an icon at the start of a row. */
export function IconTile({ d, tone = 'blue', size = 38 }: { d: string; tone?: Tone; size?: number }) {
  return (
    <Tile tone={tone} size={size}>
      <Icon d={d} size={Math.round(size * 0.52)} color={tileFg(tone)} sw={2} />
    </Tile>
  );
}

/** A calm empty part: an icon, what is not there, and what will show there. */
export function EmptyCard({ d, title, body, testID, children }: { d: string; title: string; body: string; testID: string; children?: ReactNode }) {
  return (
    <Card gap={12} testID={testID}>
      <Row gap={12} align="flex-start">
        <IconTile d={d} size={44} />
        <Col grow gap={4}>
          <Txt v="h2">{title}</Txt>
          <Txt v="small" muted>{body}</Txt>
        </Col>
      </Row>
      {children}
    </Card>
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

// ------------------------------------------------------------------ the ID card in the header

interface IdCardProps {
  name: string;
  code: string | null;
  facts: SeekerFacts;
  /** Only the server's own ID check. */
  verified: boolean;
  /** Our team is looking at the ID. */
  checking?: boolean;
  /** The photo step is done. */
  hasPhoto: boolean;
  /** The picture itself, when the server sent it. */
  photoUrl?: string | null;
  onPress: () => void;
}

/**
 * The design's ID card with the person's own details. Drawn here and not with ui.tsx's <IdCard>: that one keeps its top
 * line on one row, so on a phone of 390 points or less "Not verified yet" is cut off; here the line wraps.
 */
export function SeekerIdCard({ name, code, facts, verified, checking = false, hasPhoto, photoUrl, onPress }: IdCardProps) {
  const where = facts.area && facts.travelKm ? t2('{area} · up to {n} km away', { area: facts.area, n: facts.travelKm }) : facts.area;
  const chips = [facts.pay ? t2('Wants {pay}', { pay: facts.pay }) : null, [shiftName(facts.shift), facts.jobType].filter(Boolean).join(' · ') || null].filter((x): x is string => x !== null);
  const state = t2(verified ? 'VERIFIED' : checking ? 'ID being checked' : 'Not verified yet');
  const words = [name, state, facts.work, where, ...chips, facts.languages, code ? t2('Laboura ID {code}', { code }) : null, t2('Edit my details')].filter(Boolean).join('. ');
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={words} style={styles.idWrap} testID="j2-id-card">
      <LinearGradient colors={['#021C4D', C.blue, '#1A8CFF']} locations={[0, 0.65, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.idCard}>
        <LinearGradient colors={[C.gold, C.orange, C.cyan]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 6 }} />
        <View style={styles.idBody}>
          <View style={styles.idTop}>
            <Row gap={8} style={{ flexShrink: 1 }}>
              <Logo size={28} />
              <Text style={styles.idBrand}>Laboura</Text>
              <Text style={styles.idKind}>{t2('JOB SEEKER ID')}</Text>
            </Row>
            <View style={verified ? styles.idVerified : styles.idNotVerified} testID="j2-id-state">
              {verified ? <Icon d={ic.check} size={13} color={C.navy} sw={3.5} /> : null}
              <Text style={{ fontFamily: verified ? fonts.body700 : fonts.body600, fontSize: 12, color: verified ? C.navy : C.white, flexShrink: 1 }}>{state}</Text>
            </View>
          </View>
          <Row gap={12} align="flex-start">
            <View>
              <Avatar w={84} h={100} radius={14} ring={verified ? C.gold : 'rgba(255,255,255,0.6)'} uri={photoUrl} />
              {hasPhoto && photoUrl ? null : (
                <View style={styles.idHint}>
                  <Text style={styles.idHintText}>{t2(hasPhoto ? 'Photo done' : 'Add photo')}</Text>
                </View>
              )}
            </View>
            <Col grow gap={4}>
              <Text style={[styles.idName, tall(24)]}>{name}</Text>
              {facts.work ? <Text style={styles.idLine1}>{facts.work}</Text> : null}
              {where ? <Text style={styles.idLine2}>{where}</Text> : null}
              {chips.length > 0 ? (
                <Row wrap gap={6} style={{ marginTop: 2 }}>
                  {chips.map((chip) => (
                    <View key={chip} style={styles.idChip}>
                      <Text style={styles.idChipText}>{chip}</Text>
                    </View>
                  ))}
                </Row>
              ) : null}
            </Col>
          </Row>
          <View style={styles.idFoot}>
            {code ? <Text style={styles.idFootText}>{t2('ID {code}', { code })}</Text> : null}
            {facts.languages ? <Text style={styles.idFootText}>{facts.languages}</Text> : null}
            <Text style={styles.idFootText}>{`${t2('Change')} ›`}</Text>
          </View>
        </View>
      </LinearGradient>
    </Pressable>
  );
}

// ------------------------------------------------------------------ "What's happening"

interface HappeningProps {
  /** The small word above the title. */
  pill?: string;
  tone?: 'good' | 'due';
  /** The person waits for our team: an amber word and a quiet button. */
  waiting?: boolean;
  /** On the right of the small word: how long there is. */
  when?: string | null;
  title: string;
  /** The job it is about. */
  about?: string | null;
  /** What is done already: green ticks under the words. */
  done?: readonly string[];
  body: string | null;
  button?: { label: string; onPress: () => void; testID: string } | null;
  testID: string;
}

/** The design's first card: what is going on now, and the one thing to do next. */
export function Happening({ pill = "What's happening", tone, waiting, when, title, about, body, done = [], button, testID }: HappeningProps) {
  return (
    <Card variant="focus" tone={tone} testID={testID}>
      <Between style={styles.wrap}>
        <Pill tone={waiting ? 'amber' : tone === 'due' ? 'orange' : tone === 'good' ? 'green' : 'blue'}>{pill}</Pill>
        {when ? <Txt v="tiny" muted w={600}>{when}</Txt> : null}
      </Between>
      <Txt v="title">{title}</Txt>
      {about ? <Txt v="small" w={600}>{about}</Txt> : null}
      {body ? <Txt v="small" muted>{body}</Txt> : null}
      {done.length > 0 ? (
        <Row wrap gap={6}>
          {done.map((word) => <Pill key={word} tone="green" d={ic.check}>{word}</Pill>)}
        </Row>
      ) : null}
      {button ? <Btn size="lg" variant={waiting ? 'line' : 'primary'} label={button.label} onPress={button.onPress} testID={button.testID} /> : null}
    </Card>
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

/** Its time, its place, the way there, and Laboura's own number. The map piece shows only when the server sent the pin. */
export function NextInterview({ meeting, onAll, onOpen, testID }: { meeting: NextMeeting; onAll: () => void; onOpen: () => void; testID: string }) {
  const now = useNow();
  const phone = useSupport().phone;
  const narrow = useNarrow();
  const byPhone = meeting.interviewType === 'phone';
  const pin = !byPhone && meeting.latitude !== null && meeting.longitude !== null ? { latitude: meeting.latitude, longitude: meeting.longitude } : null;
  const map = byPhone ? null : mapUrl({ name: meeting.businessName ?? '', address: meeting.address, area: null, contactPerson: null, latitude: meeting.latitude, longitude: meeting.longitude });
  const left = leftWords(meeting.startsAt, now);
  const kind = interviewKind(meeting);
  const buttons = (
    <>
      {map ? <Btn size="sm" variant="sec2" d={ic.pin} label="Directions" flex={!narrow} block onPress={() => openUrl(map)} testID={`${testID}-map`} /> : null}
      {phone ? <Btn size="sm" variant="line" d={ic.phone} label="Call Laboura" flex={!narrow} block onPress={() => openUrl(callUrl(phone))} testID={`${testID}-call`} /> : null}
    </>
  );
  return (
    <>
      <Sec title="Next interview" link={t2('All')} onLink={onAll} />
      <Card gap={0} style={{ padding: 0, overflow: 'hidden' }} testID={testID}>
        {pin ? (
          <View testID={`${testID}-pin`}>
            <RealMap at={pin} height={150} label={t2('Map of {area}', { area: meeting.businessName ?? '' })} />
          </View>
        ) : null}
        <Col gap={8} style={{ paddingTop: 14, paddingHorizontal: 16, paddingBottom: 16 }}>
          <Between style={styles.wrap}>
            <Pill tone="blue">{whenIst(meeting.startsAt)}</Pill>
            {left || kind ? <Txt v="tiny" muted>{[left, kind].filter(Boolean).join(' · ')}</Txt> : null}
          </Between>
          <Txt v="h2">{[meeting.trade ? t2(meeting.trade) : null, meeting.businessName ? asTyped(meeting.businessName) : null].filter(Boolean).join(' · ') || 'Your interview is booked'}</Txt>
          {meeting.address ? <Txt v="small" muted>{asTyped(meeting.address)}</Txt> : null}
          {map || phone ? narrow ? <Col gap={8}>{buttons}</Col> : <Row gap={8} align="stretch">{buttons}</Row> : null}
          <Btn size="sm" variant="ghost" block label="See your interview" onPress={onOpen} testID={`${testID}-open`} />
          <Txt v="tiny" muted>If you cannot go, tell Laboura before the interview starts. Missing it without telling us counts as a warning.</Txt>
        </Col>
      </Card>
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
  // As in the design: this part shows once there is news.
  if (items.length === 0) return null;
  return (
    <>
      <Sec title="Latest" link={t2('All')} onLink={onAll} />
      <Card gap={0} onPress={onAll} testID="j2-latest">
        {items.map((m, i) => (
          <Step key={m.id} color={m.readAt ? '#7385A8' : m.priority === 'urgent' ? C.orange : C.blue} last={i === items.length - 1}>
            <Between align="flex-start">
              <Txt v="small" w={700} style={{ flex: 1 }}>{alertText(m.title)}</Txt>
              <Txt v="tiny" muted>{shortTime(m.createdAt, now)}</Txt>
            </Between>
            <Txt v="tiny" muted>{alertText(m.body)}</Txt>
          </Step>
        ))}
      </Card>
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

/** The green card once the server says he has a job. The details come from his journey; without it the card still stands. */
export function JobFoundHero({ profileId }: { profileId: string }) {
  const nav = useNav();
  const api = useCustomerApi();
  const journey = useQuery({ queryKey: queryKeys.journey(profileId), queryFn: () => api.journey(profileId), enabled: profileId !== '' });
  const job = jobFound(journey.data);
  const { map } = job;
  const title = [job.trade ? t2(job.trade) : null, job.business ? asTyped(job.business) : null].filter(Boolean).join(' · ');
  return (
    <View testID="j2-joined">
      <Hero tone="good">
        <Pill tone="white">You got the job</Pill>
        <Txt color={C.white} size={22} style={{ fontFamily: fonts.display800 }}>{title || 'You have a job'}</Txt>
        {job.joiningDate || job.salaryPaise ? (
          <Row gap={10} align="stretch">
            {job.joiningDate ? <Glass label="Joining day" value={formatDayIst(job.joiningDate)} /> : null}
            {job.salaryPaise ? <Glass label="Salary" value={rupees(job.salaryPaise)} /> : null}
          </Row>
        ) : null}
        <Txt v="hs">If something is wrong at work, talk to Laboura in Help.</Txt>
        {map ? <Btn variant="white" d={ic.pin} label="Directions to work" onPress={() => openUrl(map)} testID="j2-joined-map" /> : null}
        <Btn variant="white" label="See my jobs" onPress={() => nav.go('J7MyJobs')} testID="j2-joined-jobs" />
      </Hero>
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
      <EmptyCard d={ic.rupee} title="No refund is due" body="Talk to Laboura in Help if you want to know why." testID="j2-refund">
        <Btn label="Talk to Laboura" variant="line" size="sm" onPress={() => nav.go('X2Help')} testID="j2-refund-help" />
      </EmptyCard>
    );
  }
  const paid = refund.status === 'paid';
  const sending = refund.status === 'with_finance';
  return (
    <View style={{ gap: 14 }} testID="j2-refund">
      <Hero tone="calm">
        <Pill tone="white">Refund</Pill>
        <Txt color={C.white} size={21} style={{ fontFamily: fonts.display800 }}>{t2(paid ? 'Your {amount} is paid back' : 'Your {amount} is coming back', { amount })}</Txt>
        <Txt v="hs">{paid ? 'Look for it in your bank or UPI app.' : 'We check once, then our finance team sends it to you.'}</Txt>
        <Btn variant="white" label="My payments" onPress={() => nav.go('Q1Payment')} testID="j2-refund-payments" />
      </Hero>
      <Card gap={0} testID="j2-refund-steps">
        <Step color={C.green} title="Your refund is due" sub={refund.dueOn ? formatDateKey(refund.dueOn.slice(0, 10)) : undefined} />
        <Step color={paid ? C.green : sending ? C.blue : C.line} muted={!paid && !sending} title="Our finance team sends it" />
        <Step color={paid ? C.green : C.line} muted={!paid} last title="Paid back" sub={paid ? (refund.upiRef ? t2('UPI reference {ref}', { ref: refund.upiRef }) : undefined) : 'You will see the UPI reference here.'} />
      </Card>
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

/** One job in the two columns of Home. */
export function HomeJobCard({ job, onOpen }: { job: SuitableJob; onOpen: () => void }) {
  const where = [businessKindWords(job.businessKind), job.area].filter(Boolean).join(' · ');
  const pay = payRange(job);
  const more = [shiftName(job.shift), ...job.extras.map(extraWords)].filter(Boolean).join(' · ');
  const distance = distanceWords(job.distanceKm);
  return (
    <Card onPress={onOpen} gap={6} style={{ padding: 12, flexGrow: 1 }} testID={`j2-job-${job.id}`}>
      <Between gap={6} style={styles.wrap}>
        <InterestPill interest={job.interest} full />
        {distance ? <Txt v="tiny" muted>{distance}</Txt> : null}
      </Between>
      <Txt v="h2" size={16}>{jobTitle(job)}</Txt>
      {where ? <Txt v="tiny" muted>{where}</Txt> : null}
      {pay ? <Txt v="money" size={15} color={C.greenText}>{t2('{amount} a month', { amount: pay })}</Txt> : null}
      {more ? <Txt v="tiny" muted>{more}</Txt> : null}
    </Card>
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
  idWrap: { marginTop: 10, borderRadius: 24, borderWidth: 2, borderColor: 'rgba(255,255,255,0.55)' },
  idCard: { borderRadius: 22, overflow: 'hidden' },
  idBody: { paddingVertical: 12, paddingHorizontal: 14, gap: 10 },
  idTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  idBrand: { fontFamily: fonts.display700, fontSize: 15, color: C.white },
  idKind: { fontFamily: fonts.body500, fontSize: 10.5, letterSpacing: 1.5, color: C.white, opacity: 0.85, flexShrink: 1 },
  idVerified: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.gold, borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10 },
  idNotVerified: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.7)', borderRadius: 999, paddingVertical: 3, paddingHorizontal: 10 },
  idHint: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(3,43,115,0.85)', paddingVertical: 3, borderBottomLeftRadius: 14, borderBottomRightRadius: 14 },
  idHintText: { fontFamily: fonts.body700, fontSize: 11, color: C.white, textAlign: 'center' },
  idName: { fontFamily: fonts.display700, fontSize: 20, lineHeight: 24, color: C.white },
  idLine1: { fontFamily: fonts.body600, fontSize: 15, color: C.white },
  idLine2: { fontFamily: fonts.body400, fontSize: 13, color: C.white, opacity: 0.9 },
  idChip: { backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 999, paddingVertical: 3, paddingHorizontal: 9, maxWidth: '100%' },
  idChipText: { fontFamily: fonts.body600, fontSize: 12.5, color: C.white },
  idFoot: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12, rowGap: 4, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.22)', paddingTop: 8 },
  idFootText: { fontFamily: fonts.body500, fontSize: 12, color: C.white },
});

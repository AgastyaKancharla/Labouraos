import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { interestQueryKeys } from '@/api/interest';
import { meetingQueryKeys, type Match, type MeetingAnswer, type MeetingPlans, type MeetingTime, type PlanOffer, type PositionPlan } from '@/api/meetings';
import { queryKeys } from '@/api/queryClient';
import type { ProfileSummary } from '@/api/types';
import { v3bQueryKeys } from '@/api/v3b';
import { useI18n } from '@/i18n';
import { callUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { useTopOn } from '../fit';
import { asTyped, t2, t2Join } from '../i18n';
import { formatDateKey, formatDayIst, formatShiftTime, formatTimeIst } from '../i18n/format';
import { useNav } from '../nav';
import { Between, Btn, Card, Chip, Col, DL, Input, Note, NOTE_FG, Pill, Row, Sec, Txt, ic, type Tone } from '../ui';
import { amountText, isBusinessOwner } from './accountParts';
import { payLine } from './bizParts';
import { plainError } from './jobSeekerForm';
import { leftWords, whenIst } from './journeyParts';
import { AskedPayment, isPaymentsOff, LOOK_AGAIN_MS, useMeetingsOn } from './payParts';
import { ShopCheckSteps } from './shopParts';

/**
 * Paid interviews (the server's switch `appInterviews`; contract §26): one card for each pair where both said Interested,
 * with the one thing to do next. The order is the owner's: the business picks times and pays for the position, then the job
 * seeker picks a time, passes the ID check and pays the fee once, and only then do both see the name, the time and the place.
 *
 * Everything here is what the server says. No phone number of the other side is ever sent or drawn: a call goes to Laboura's
 * own number. Nothing here says that a person is checked before they are, and nothing says "paid" by itself.
 */

type Side = 'job_seeker' | 'business';
type T = Parameters<typeof plainError>[0];

export function useMatches(profileId: string) {
  const api = useCustomerApi();
  const on = useMeetingsOn();
  const list = useQuery({
    queryKey: meetingQueryKeys.matches(profileId),
    queryFn: () => api.matches(profileId),
    enabled: on && profileId !== '',
    refetchOnMount: 'always',
    // A payment or an ID check moves the match on without a tap: look again while one is awaited.
    refetchInterval: (q) => (q.state.data?.some((m) => m.meeting?.state === 'waiting_payment' || m.meeting?.state === 'accepted') ? LOOK_AGAIN_MS : false),
  });
  return { on, list, matches: on ? (list.data ?? []) : [] };
}

/** The states that ask this side to do something now. */
const ASKS: Record<Side, readonly string[]> = {
  job_seeker: ['waiting_seeker', 'accepted', 'answer_due'],
  business: ['none', 'waiting_payment', 'needs_times', 'answer_due', 'not_taken', 'declined', 'no_show', 'cancelled'],
};
const stateOf = (m: Match): string => m.meeting?.state ?? 'none';
export const needsYou = (m: Match, side: Side): boolean => ASKS[side].includes(stateOf(m));

export function meetingProblem(t: T, err: unknown): string {
  if (isApiError(err) && !err.isNetworkError) {
    switch (err.code) {
      case 'MEETING_CHANGED':
      case 'MEETING_NOT_FOUND':
        return 'This changed meanwhile. Look at the card again.';
      case 'POSITION_LOCKED':
        return 'You already picked someone for this position. Finish that interview, or let that person go, and then pick the next one.';
      case 'CHECK_FIRST':
        return 'One short check comes first. Nothing is paid before it.';
      case 'AGREEMENT_NEEDED':
        return 'Sign the business agreement first. Then you can fix interviews.';
      case 'PERSON_NOT_AVAILABLE':
        return 'This person cannot take another interview now. Pick someone else.';
      case 'FIRST_HIRE_NOT_USED':
        return 'You already paid a first hire fee, and Laboura will use it. Do not pay again. Talk to Laboura in Help.';
      case 'NO_LONGER_SUITABLE':
        return 'This is not possible any more: the vacancy or the match is closed.';
      case 'PAYMENTS_OFF':
        return 'Nothing is paid in the app right now, and nothing is charged.';
      case 'NOT_ALLOWED':
        return 'This cannot be done here now. Talk to Laboura in Help.';
      case 'VALIDATION_FAILED':
        return 'Please check what you picked and try again.';
      default:
        if (isPaymentsOff(err)) return 'Nothing is paid in the app right now, and nothing is charged.';
    }
  }
  return plainError(t, err);
}

/** One answer at a time; the list is asked again after it, whatever came back. */
function useMeetingAction<A>(profileId: string, call: (input: A) => Promise<unknown>, onDone?: () => void) {
  const client = useQueryClient();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: meetingQueryKeys.matches(profileId) });
    void client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
    void client.invalidateQueries({ queryKey: queryKeys.payments(profileId) });
    // The same step also shows on the vacancies, the interviews and the lists of people and jobs.
    void client.invalidateQueries({ queryKey: v3bQueryKeys.hiring(profileId) });
    void client.invalidateQueries({ queryKey: queryKeys.journey(profileId) });
    void client.invalidateQueries({ queryKey: interestQueryKeys.jobs(profileId) });
    void client.invalidateQueries({ queryKey: ['suitable-people', profileId] });
  };
  return useMutation({ mutationFn: call, onSuccess: () => { onDone?.(); refresh(); }, onError: refresh });
}

function Problem({ error, testID }: { error: unknown; testID: string }) {
  const { t } = useI18n();
  if (!error) return null;
  return (
    <Note tone="bad">
      <Txt v="note" color={NOTE_FG.bad} testID={testID}>{meetingProblem(t, error)}</Txt>
    </Note>
  );
}

// ------------------------------------------------------------------ picking days and times

const DAY_MS = 24 * 60 * 60 * 1000;
const IST_MS = 5.5 * 60 * 60 * 1000;
const istKey = (ms: number): string => new Date(ms + IST_MS).toISOString().slice(0, 10);
const minutes = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
const clockOf = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const startsAt = (t: MeetingTime): number => Date.parse(`${t.date}T${t.time}:00+05:30`);

/** The days (a week of them) and the start times the server allows. */
export function pickable(times: MeetingPlans['times']): { days: string[]; clocks: string[]; open: (t: MeetingTime) => boolean } {
  const first = Date.parse(times.notBefore) || Date.now() + DAY_MS;
  const clocks: string[] = [];
  for (let m = minutes(times.from); m + 60 <= minutes(times.to); m += 60) clocks.push(clockOf(m));
  const open = (t: MeetingTime) => startsAt(t) >= first;
  const days = Array.from({ length: 8 }, (_, i) => istKey(first + i * DAY_MS)).filter((date) => clocks.some((time) => open({ date, time }))).slice(0, 7);
  return { days, clocks, open };
}

export const timeWords = (t: MeetingTime): string => `${formatDateKey(t.date)}, ${formatShiftTime(t.time)}`;

function TimePicker({ times, value, onChange, testID }: { times: MeetingPlans['times']; value: MeetingTime[]; onChange: (next: MeetingTime[]) => void; testID: string }) {
  const { days, clocks, open } = pickable(times);
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? days[0] ?? null;
  const has = (t: MeetingTime) => value.some((x) => x.date === t.date && x.time === t.time);
  const toggle = (t: MeetingTime) => onChange(has(t) ? value.filter((x) => !(x.date === t.date && x.time === t.time)) : value.length < times.max ? [...value, t] : value);
  return (
    <Col gap={10}>
      <Txt v="lbl">{t2('Pick 1 to {n} times that suit you', { n: times.max })}</Txt>
      <Row wrap gap={8}>
        {days.map((d) => (
          <Chip key={d} label={formatDateKey(d)} on={day === d} onPress={() => setPicked(d)} />
        ))}
      </Row>
      {day ? (
        <View style={styles.clocks}>
          <Row wrap gap={8}>
            {clocks.filter((time) => open({ date: day, time })).map((time) => (
              <Chip key={time} label={formatShiftTime(time)} on={has({ date: day, time })} onPress={() => toggle({ date: day, time })} />
            ))}
          </Row>
        </View>
      ) : null}
      {value.length > 0 ? <Txt v="small" testID={`${testID}-picked`}>{t2('Your times: {times}', { times: [...value].sort((a, b) => startsAt(a) - startsAt(b)).map(timeWords).join(' · ') })}</Txt> : null}
    </Col>
  );
}

// ------------------------------------------------------------------ business: pay for a position

function planPoints(p: PlanOffer): string[] {
  const again = p.freeRebookings > 0 ? 'If the person does not come, one more interview is free' : null;
  const points = p.plan === 'single'
    ? ['One person, one interview', 'The next person is a new payment', 'No replacement']
    : [
        t2('Up to {n} people for this position, one after the other', { n: p.people }),
        p.replacement ? t2('Up to {n} free replacements if they leave within {days} days', { n: p.replacement.times, days: p.replacement.days }) : null,
      ];
  return [...points, again].filter((x): x is string => x !== null);
}

function PlanCard({ plan, on, onPick, testID }: { plan: PlanOffer; on: boolean; onPick: () => void; testID: string }) {
  return (
    <Card variant={on ? 'focus' : 'flat'} gap={6} onPress={onPick} testID={testID}>
      <Between>
        <Txt v="h2" style={{ flexShrink: 1 }}>{plan.plan === 'single' ? 'One interview' : 'With replacement'}</Txt>
        {on ? <Pill tone="blue">Chosen</Pill> : null}
      </Between>
      <Txt v="title">{amountText(plan.totalPaise)}</Txt>
      {plan.gstPaise > 0 ? <Txt v="tiny" muted>{t2('{fee} + {gst} GST', { fee: amountText(plan.feePaise), gst: amountText(plan.gstPaise) })}</Txt> : null}
      {planPoints(plan).map((line) => <Txt key={line} v="small">{line}</Txt>)}
    </Card>
  );
}

/** Times, then the plan (unless this position is paid for), then the payment. */
function PickThisPerson({ profile, match }: { profile: ProfileSummary; match: Match }) {
  const api = useCustomerApi();
  const nav = useNav();
  const ref = match.person?.ref ?? '';
  const plans = useQuery({ queryKey: meetingQueryKeys.plans(profile.id, match.vacancyId, ref), queryFn: () => api.meetingPlans(profile.id, match.vacancyId, ref), refetchOnMount: 'always', retry: false });
  const [times, setTimes] = useState<MeetingTime[]>([]);
  const [plan, setPlan] = useState<PositionPlan | null>(null);
  const start = useMeetingAction(profile.id, () => api.startMeeting(profile.id, match.vacancyId, ref, { times, ...(plans.data?.covered ? {} : { plan: plan ?? undefined }) }));
  const id = `match-${match.key}`;
  const p = plans.data;
  if (!p) return plans.isError ? <><Problem error={plans.error} testID={`${id}-problem`} /><Btn label="Try again" variant="line" size="sm" onPress={() => void plans.refetch()} testID={`${id}-again`} /></> : <Txt v="note">Loading…</Txt>;
  if (p.check === 'vacancy') {
    return <Note tone="info"><Txt v="note" color={NOTE_FG.info} testID={`${id}-vacancy-check`}>Our team looks at this vacancy first, because its pay or the number of people is unusual. You can fix the interview after that. Nothing is paid before it.</Txt></Note>;
  }
  if (p.check !== 'done') {
    return (
      <>
        <Txt v="small">Before your first payment, we make sure that your shop is real.</Txt>
        <ShopCheckSteps profileId={profile.id} onDone={() => void plans.refetch()} />
      </>
    );
  }
  if (!p.agreementSigned) {
    return (
      <>
        <Txt v="small">Sign the business agreement first. Then you can fix interviews.</Txt>
        <Btn label="Read and sign the agreement" onPress={() => nav.go('J9Verify', { for: 'business' })} testID={`${id}-sign`} />
      </>
    );
  }
  if (!p.covered && !p.paymentsOn) return <Note tone="info">Nothing is paid in the app right now, and nothing is charged.</Note>;
  const ready = times.length > 0 && (p.covered !== null || plan !== null);
  const chosen = p.plans.find((x) => x.plan === plan) ?? null;
  return (
    <Col gap={12}>
      <TimePicker times={p.times} value={times} onChange={setTimes} testID={id} />
      {p.covered ? (
        <Note tone="ok"><Txt v="note" color={NOTE_FG.ok} testID={`${id}-covered`}>This position is already paid for. You pay nothing for this person.</Txt></Note>
      ) : (
        <>
          <Txt v="lbl">Choose how you want to pay for this position</Txt>
          {p.plans.map((x) => <PlanCard key={x.plan} plan={x} on={plan === x.plan} onPick={() => setPlan(x.plan)} testID={`${id}-plan-${x.plan}`} />)}
        </>
      )}
      <Txt v="note">{t2('After that the person has {n} hours to take the interview. If they do not, you pick someone else and do not pay again.', { n: p.seekerHours })}</Txt>
      <Problem error={start.error} testID={`${id}-problem`} />
      <Btn
        size="lg"
        label={start.isPending ? 'Sending…' : chosen && !p.covered ? t2('Go to pay {amount}', { amount: amountText(chosen.totalPaise) }) : 'Send these times'}
        disabled={!ready || start.isPending}
        onPress={() => start.mutate(undefined)}
        testID={`${id}-start`}
      />
    </Col>
  );
}

/** The payment of a position already asked for. The server answers the same request again. */
function PayForPosition({ profile, match }: { profile: ProfileSummary; match: Match }) {
  const api = useCustomerApi();
  const ref = match.person?.ref ?? '';
  const id = `match-${match.key}`;
  const asked = useQuery({ queryKey: ['meeting-payment', match.meeting?.id], queryFn: () => api.startMeeting(profile.id, match.vacancyId, ref, {}), retry: false, gcTime: 0 });
  if (!asked.data) return asked.isError ? <Problem error={asked.error} testID={`${id}-problem`} /> : <Txt v="note">Loading…</Txt>;
  if (!asked.data.payPageToken) return <Note tone="info">Nothing is paid in the app right now, and nothing is charged.</Note>;
  return <AskedPayment token={asked.data.payPageToken} profileId={profile.id} canPay />;
}

function NewTimes({ profile, match }: { profile: ProfileSummary; match: Match }) {
  const api = useCustomerApi();
  const ref = match.person?.ref ?? '';
  const id = `match-${match.key}`;
  const plans = useQuery({ queryKey: meetingQueryKeys.plans(profile.id, match.vacancyId, ref), queryFn: () => api.meetingPlans(profile.id, match.vacancyId, ref), refetchOnMount: 'always', retry: false });
  const [times, setTimes] = useState<MeetingTime[]>([]);
  const send = useMeetingAction(profile.id, () => api.offerMeetingTimes(profile.id, match.meeting!.id, times));
  if (!plans.data) return plans.isError ? <Problem error={plans.error} testID={`${id}-problem`} /> : <Txt v="note">Loading…</Txt>;
  return (
    <Col gap={12}>
      <TimePicker times={plans.data.times} value={times} onChange={setTimes} testID={id} />
      <Problem error={send.error} testID={`${id}-problem`} />
      <Btn label={send.isPending ? 'Sending…' : 'Send these times'} disabled={times.length === 0 || send.isPending} onPress={() => send.mutate(undefined)} testID={`${id}-times`} />
    </Col>
  );
}

// ------------------------------------------------------------------ job seeker: take the interview

function TakeInterview({ profile, match }: { profile: ProfileSummary; match: Match }) {
  const api = useCustomerApi();
  const nav = useNav();
  const m = match.meeting!;
  const id = `match-${match.key}`;
  const accept = useMeetingAction(profile.id, (time: string) => api.acceptMeeting(profile.id, m.id, time));
  const decline = useMeetingAction(profile.id, () => api.declineMeeting(profile.id, m.id));
  const [sure, setSure] = useState(false);
  const busy = accept.isPending || decline.isPending;
  const accepted = m.state === 'accepted';
  // The ID check comes before the fee: nobody pays and then finds that the check did not pass.
  const next = m.needs.idWithTeam ? 'team' : m.needs.idCheck ? 'id' : m.needs.payment ? 'pay' : null;
  return (
    <Col gap={12}>
      {accepted && m.timeChosen ? <Note tone="ok"><Txt v="note" color={NOTE_FG.ok} testID={`${id}-chosen`}>{t2('You picked {when}.', { when: whenIst(m.timeChosen) })}</Txt></Note> : null}
      {!accepted ? (
        <>
          <Txt v="lbl">Pick the time you can go</Txt>
          {m.timesOffered.map((time) => (
            <Btn key={time} label={`${formatDayIst(time)}, ${formatTimeIst(time)}`} variant="line" disabled={busy} onPress={() => accept.mutate(time)} testID={`${id}-time-${time}`} />
          ))}
        </>
      ) : next === 'team' ? (
        <Note tone="info"><Txt v="note" color={NOTE_FG.info} testID={`${id}-id-team`}>Our team is looking at the ID you sent. Your time has stopped until they finish, so you lose nothing. We tell you in Alerts.</Txt></Note>
      ) : next === 'id' ? (
        <>
          <Txt v="small">Next: your ID check. It comes before the fee, so you never pay before it is done.</Txt>
          <Btn label="Do my ID check" size="lg" onPress={() => nav.go('J9Verify', { pay: '1' })} testID={`${id}-id`} />
        </>
      ) : next === 'pay' ? (
        <>
          <Txt v="small">Last step: confirm your interview by paying the interview fee. You pay it once, and it covers up to 3 interviews.</Txt>
          <Btn label="Confirm your interview" size="lg" onPress={() => nav.go('P1Pay')} testID={`${id}-pay`} />
        </>
      ) : (
        <Txt v="small">Everything is done. The interview is being fixed.</Txt>
      )}
      <Problem error={accept.error ?? decline.error} testID={`${id}-problem`} />
      {sure ? (
        <Row gap={8}>
          <Btn label="Go back" variant="line" flex disabled={busy} onPress={() => setSure(false)} testID={`${id}-back`} />
          <Btn label={decline.isPending ? 'Sending…' : 'Say no'} variant="danger" flex disabled={busy} onPress={() => decline.mutate(undefined)} testID={`${id}-no-sure`} />
        </Row>
      ) : (
        <Btn label="I cannot take this interview" variant="ghost" disabled={busy} onPress={() => setSure(true)} testID={`${id}-no`} />
      )}
    </Col>
  );
}

// ------------------------------------------------------------------ both: the fixed interview, and what came of it

export function mapUrl(p: NonNullable<Match['place']>): string | null {
  if (p.latitude !== null && p.longitude !== null) return `https://www.google.com/maps/dir/?api=1&destination=${p.latitude},${p.longitude}`;
  return p.address ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.address)}` : null;
}

function Fixed({ side, match }: { side: Side; match: Match }) {
  const nav = useNav();
  const phone = useSupport().phone;
  const id = `match-${match.key}`;
  const p = match.place;
  const map = p ? mapUrl(p) : null;
  const rows: [string, string | null][] = side === 'business'
    ? [['Person', match.person?.name ? asTyped(match.person.name) : null]]
    : [['Business', p ? asTyped(p.name) : null], ['Address', p?.address ?? p?.area ?? null], ['Ask for', p?.contactPerson ? asTyped(p.contactPerson) : null]];
  const facts = rows.filter((row): row is [string, string] => row[1] !== null);
  return (
    <Col gap={10}>
      {match.meeting?.startsAt ? <Txt v="title" testID={`${id}-when`}>{whenIst(match.meeting.startsAt)}</Txt> : null}
      <Col>{facts.map(([k, v], i) => <DL key={k} k={k} v={v} last={i === facts.length - 1} />)}</Col>
      {map ? <Btn label="Directions" variant="sec2" d={ic.pin} onPress={() => openUrl(map)} testID={`${id}-map`} /> : null}
      {phone ? (
        <>
          <Btn label="Call through Laboura" variant="green" d={ic.phone} onPress={() => openUrl(callUrl(phone))} testID={`${id}-call`} />
          <Txt v="tiny" muted center>{side === 'business' ? 'Our team answers and connects you to the person. Numbers are not shown.' : 'Our team answers and connects you to the business. Numbers are not shown.'}</Txt>
        </>
      ) : null}
      {side === 'job_seeker' ? <Btn label="Change the time" variant="line" onPress={() => nav.go('J6Interview')} testID={`${id}-change`} /> : null}
      <Btn label="I have a problem" variant="ghost" onPress={() => nav.go('Q3InterviewIssues', { for: side })} testID={`${id}-issue`} />
    </Col>
  );
}

const REASONS: readonly { key: string; words: string }[] = [
  { key: 'skills', words: 'Skills do not fit' },
  { key: 'experience', words: 'Not enough experience' },
  { key: 'salary_expectation', words: 'Wants more salary' },
  { key: 'other', words: 'Another reason' },
];

function HowDidItGo({ side, profile, match }: { side: Side; profile: ProfileSummary; match: Match }) {
  const api = useCustomerApi();
  const id = `match-${match.key}`;
  const m = match.meeting!;
  const [asking, setAsking] = useState<'selected' | 'not_selected' | 'no_show' | null>(null);
  const [pay, setPay] = useState('');
  const [day, setDay] = useState<string | null>(null);
  const [reason, setReason] = useState('other');
  const send = useMeetingAction(profile.id, (answer: MeetingAnswer) => api.answerMeeting(profile.id, m.id, answer));
  const busy = send.isPending;
  const [days] = useState(() => Array.from({ length: 10 }, (_, i) => istKey(Date.now() + i * DAY_MS)));
  const salaryPaise = Number(pay) * 100;
  const business = side === 'business';
  const payload: MeetingAnswer | null = asking === null ? null
    : !business || asking === 'no_show' ? { answer: asking }
    : asking === 'not_selected' ? { answer: asking, reason }
    : pay !== '' && salaryPaise > 0 && day ? { answer: asking, salaryPaise, joiningDate: day } : null;
  return (
    <Col gap={10}>
      <Txt v="lbl">{business ? 'Did you select this person?' : 'Did the business select you?'}</Txt>
      <Row gap={8}>
        <Btn label="Selected" variant={asking === 'selected' ? 'green' : 'line'} flex disabled={busy} onPress={() => setAsking('selected')} testID={`${id}-selected`} />
        <Btn label="Not selected" variant={asking === 'not_selected' ? 'primary' : 'line'} flex disabled={busy} onPress={() => setAsking('not_selected')} testID={`${id}-not-selected`} />
      </Row>
      {business ? <Btn label="The person did not come" variant="ghost" disabled={busy} onPress={() => setAsking('no_show')} testID={`${id}-no-show`} /> : null}
      {business && asking === 'selected' ? (
        <>
          <Input label="Monthly pay you agreed" prefix="₹" value={pay} onChangeText={(text) => setPay(text.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" testID={`${id}-salary`} />
          <Txt v="lbl">When does the person start?</Txt>
          <Row wrap gap={8}>{days.map((d) => <Chip key={d} label={formatDateKey(d)} on={day === d} onPress={() => setDay(d)} />)}</Row>
        </>
      ) : null}
      {business && asking === 'not_selected' ? <Row wrap gap={8}>{REASONS.map((r) => <Chip key={r.key} label={r.words} on={reason === r.key} onPress={() => setReason(r.key)} />)}</Row> : null}
      {business && asking === 'no_show' ? <Txt v="small" muted>If the person says they came, our team checks first.</Txt> : null}
      <Problem error={send.error} testID={`${id}-problem`} />
      {asking !== null ? <Btn size="lg" label={busy ? 'Sending…' : 'Send my answer'} disabled={busy || payload === null} onPress={() => payload && send.mutate(payload)} testID={`${id}-send`} /> : null}
    </Col>
  );
}

// ------------------------------------------------------------------ the card

interface Words { pill: string; tone: Tone; body: string | null }

export function matchWords(side: Side, m: Match, now: number): Words {
  const left = leftWords(m.meeting?.payBy ?? null, now);
  const w = (pill: string, tone: Tone, body: string | null = null): Words => ({ pill, tone, body });
  switch (stateOf(m)) {
    case 'none':
      return side === 'business' ? w('Both said yes', 'green', 'Next: pick times for the interview and pay for this position.') : w('Both said yes', 'green', 'The business picks the interview times next. You pay nothing now.');
    case 'waiting_business':
      return w('Both said yes', 'green', 'The business picks the interview times next. You pay nothing now.');
    case 'waiting_payment':
      return w('Not paid yet', 'amber', 'The person hears about the interview after your payment is found in the bank.');
    case 'needs_times':
      return w('Pick new times', 'orange', 'The times you picked have passed. You do not pay again.');
    case 'waiting_seeker':
      return side === 'business' ? w('Waiting for the person', 'blue', left ? t2('Their time ends {left}. Without an answer you pick someone else and do not pay again.', { left }) : null)
        : w('An interview is waiting', 'orange', left ? t2('Your time ends {left}. After that the business can choose someone else.', { left }) : null);
    case 'accepted':
      return w('Almost there', 'orange', left ? t2('Your time ends {left}. After that the business can choose someone else.', { left }) : null);
    case 'booked':
      return w('Interview fixed', 'green');
    case 'answer_due':
      return w('How did it go?', 'orange');
    case 'waiting_other_answer':
      return w('Your answer is saved', 'blue', 'Waiting for the other side to answer.');
    case 'check':
      return w('Our team is checking', 'amber', 'The two answers are not the same, so our team calls both sides.');
    case 'selected':
      return w('Selected', 'green', side === 'business' ? 'This position is filled.' : 'Congratulations! Laboura tells you the next step for joining.');
    case 'not_selected':
      return w('Not selected', 'grey', side === 'business' ? null : 'Keep going. Say Interested in more jobs.');
    case 'no_show':
      return w('Did not come', 'red', side === 'business' ? 'You can pick a new time or another person.' : 'You missed this interview. If this is wrong, ask us to check.');
    case 'not_taken':
      return w('Not taken', 'grey', side === 'business' ? 'The person did not take the interview in time. You do not pay again for this position.' : 'The time to take this interview is over.');
    case 'declined':
      return w('Said no', 'grey', side === 'business' ? 'The person said no. You do not pay again for this position.' : null);
    case 'cancelled':
      return w('Cancelled', 'grey', 'This interview does not happen.');
    default:
      return w('Being updated', 'grey', 'Talk to Laboura in Help to know where this stands.');
  }
}

function MatchCard({ side, profile, match, now }: { side: Side; profile: ProfileSummary; match: Match; now: number }) {
  const nav = useNav();
  const api = useCustomerApi();
  const [open, setOpen] = useState(false);
  const [letGo, setLetGo] = useState(false);
  const m = match.meeting;
  const state = stateOf(match);
  useTopOn(state, false);
  const words = matchWords(side, match, now);
  const id = `match-${match.key}`;
  const cancel = useMeetingAction(profile.id, () => api.cancelMeeting(profile.id, m?.id ?? ''));
  const owner = side === 'job_seeker' || isBusinessOwner(profile);
  const job = t2Join([match.job.trade, match.job.roleTitle !== match.job.trade ? match.job.roleTitle : null], ' · ') || t2('Job');
  const title = side === 'business' ? (match.person?.name ? asTyped(match.person.name) : t2('A person')) : job;
  const pay = payLine({ salaryMinPaise: match.job.salaryMinPaise, salaryMaxPaise: match.job.salaryMaxPaise, salaryPeriod: match.job.salaryPeriod === 'daily' ? 'daily' : 'monthly' });
  const under = side === 'business' ? job : t2Join([match.job.area, pay], ' · ');
  const canPick = side === 'business' && ['none', 'not_taken', 'declined', 'no_show', 'cancelled'].includes(state);
  const canLetGo = side === 'business' && owner && ['waiting_payment', 'needs_times', 'waiting_seeker'].includes(state);

  let body: ReactNode = null;
  if (!owner && needsYou(match, side)) body = <Txt v="small" muted>Only the owner of the business can do this.</Txt>;
  else if (side === 'business' && canPick) body = open ? <PickThisPerson profile={profile} match={match} /> : <Btn label="Fix an interview" onPress={() => setOpen(true)} testID={`${id}-open`} />;
  else if (side === 'business' && state === 'waiting_payment') body = open ? <PayForPosition profile={profile} match={match} /> : <Btn label="See how to pay" onPress={() => setOpen(true)} testID={`${id}-open`} />;
  else if (side === 'business' && state === 'needs_times') body = <NewTimes profile={profile} match={match} />;
  else if (side === 'job_seeker' && (state === 'waiting_seeker' || state === 'accepted')) body = <TakeInterview profile={profile} match={match} />;
  else if (state === 'booked') body = <Fixed side={side} match={match} />;
  else if (state === 'answer_due') body = <HowDidItGo side={side} profile={profile} match={match} />;
  else if (side === 'job_seeker' && state === 'no_show') body = <Btn label="Ask us to check this" variant="line" onPress={() => nav.go('Q4Appeal')} testID={`${id}-appeal`} />;

  return (
    <Card variant={needsYou(match, side) ? 'focus' : 'plain'} tone={needsYou(match, side) ? 'due' : undefined} gap={10} testID={id}>
      <Between style={{ flexWrap: 'wrap' }}>
        <Txt v="title" style={{ flexShrink: 1 }}>{title}</Txt>
        <Pill tone={words.tone}>{words.pill}</Pill>
      </Between>
      {under ? <Txt v="small" muted>{under}</Txt> : null}
      {words.body ? <Txt v="small">{words.body}</Txt> : null}
      {body}
      {canLetGo ? (
        <>
          <Problem error={cancel.error} testID={`${id}-cancel-problem`} />
          {letGo ? (
            <Row gap={8}>
              <Btn label="Go back" variant="line" flex disabled={cancel.isPending} onPress={() => setLetGo(false)} testID={`${id}-keep`} />
              <Btn label={cancel.isPending ? 'Sending…' : 'Let this person go'} variant="danger" flex disabled={cancel.isPending} onPress={() => cancel.mutate(undefined)} testID={`${id}-cancel-sure`} />
            </Row>
          ) : (
            <Btn label="Pick someone else" variant="ghost" onPress={() => setLetGo(true)} testID={`${id}-cancel`} />
          )}
        </>
      ) : null}
    </Card>
  );
}

/** Every match of this profile, what needs an answer first. Draws nothing while the feature is off or there is no match. */
export function Matches({ side, profile, now }: { side: Side; profile: ProfileSummary | null; now: number }) {
  const { t } = useI18n();
  const { on, list, matches } = useMatches(profile?.id ?? '');
  if (!on || !profile) return null;
  if (list.isError && !list.data) {
    return (
      <>
        <Note tone="bad">{plainError(t, list.error)}</Note>
        <Btn label="Try again" variant="line" onPress={() => void list.refetch()} testID="matches-retry" />
      </>
    );
  }
  if (matches.length === 0) return null;
  const first = [...matches].sort((a, b) => Number(needsYou(b, side)) - Number(needsYou(a, side)));
  return (
    <>
      <Sec title="Both said yes" />
      {first.map((m) => <MatchCard key={m.key} side={side} profile={profile} match={m} now={now} />)}
    </>
  );
}

/** The interview of a match is fixed or already held: its own card and page say everything about it. */
export const interviewTold = (matches: Match[]): boolean => matches.some((m) => ['booked', 'answer_due', 'waiting_other_answer', 'check'].includes(stateOf(m)));

/** The interview that is fixed and still to come, the nearest first. */
export const fixedNext = (matches: Match[]): Match | null =>
  matches.filter((m) => stateOf(m) === 'booked' && m.meeting?.startsAt).sort((a, b) => Date.parse(a.meeting!.startsAt!) - Date.parse(b.meeting!.startsAt!))[0] ?? null;

/** On the homes: a card when a match waits for this person, and one for the next fixed interview. */
export function MatchNews({ side, profileId, testID }: { side: Side; profileId: string; testID: string }) {
  const nav = useNav();
  const { matches } = useMatches(profileId);
  const due = matches.filter((m) => needsYou(m, side));
  const waiting = due.length;
  // Every one of them ended without an interview: a new time or another person is what is left to do.
  const ended = side === 'business' && waiting > 0 && due.every((m) => ['not_taken', 'declined', 'no_show', 'cancelled'].includes(stateOf(m)));
  const answer = matches.some((m) => stateOf(m) === 'answer_due');
  const fixed = fixedNext(matches);
  const go = () => nav.go(side === 'business' ? 'B5Hiring' : 'J5Requests');
  const who = fixed ? (side === 'business' ? fixed.person?.name : fixed.place?.name) : null;
  return (
    <>
      {waiting > 0 ? (
        <Card variant="focus" tone="due" gap={6} testID={testID}>
          <Txt v="h2">{answer ? 'How did the interview go?' : ended ? 'The interview did not happen' : side === 'business' ? 'A match is waiting for you' : 'An interview is waiting for you'}</Txt>
          <Txt v="small" muted>{answer ? 'Tell us: Selected or Not selected.' : ended ? 'You can pick a new time or another person.' : side === 'business' ? 'You and a person both said yes. See the next step.' : 'See what to do next.'}</Txt>
          <Btn label={answer ? 'Give your answer' : 'See the next step'} size="sm" style={{ marginTop: 6 }} onPress={go} testID={`${testID}-go`} />
        </Card>
      ) : null}
      {fixed ? (
        <Card variant="focus" tone="good" gap={6} testID={`${testID}-fixed`}>
          <Txt v="h2">Your interview is fixed</Txt>
          <Txt v="small" muted>{asTyped([whenIst(fixed.meeting!.startsAt!), who].filter(Boolean).join(' · '))}</Txt>
          <Btn label="See the details" variant="line" size="sm" style={{ marginTop: 6 }} onPress={go} testID={`${testID}-fixed-go`} />
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({ clocks: { paddingTop: 2 } });

import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { interestQueryKeys } from '@/api/interest';
import { meetingQueryKeys, type Match, type MoneyBack, type MeetingAnswer, type MeetingPlans, type MeetingTime, type PlanOffer, type PositionPlan } from '@/api/meetings';
import { queryKeys } from '@/api/queryClient';
import type { JourneyEntry, ProfileSummary } from '@/api/types';
import { v3bQueryKeys } from '@/api/v3b';
import { useI18n } from '@/i18n';
import { callUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { useTopOn } from '../fit';
import { asTyped, t2, t2Join } from '../i18n';
import { formatDateKey, formatDayIst, formatShiftTime, formatTimeIst } from '../i18n/format';
import { useNav } from '../nav';
import { Avatar, Bar, Between, Btn, C, Card, Chip, Col, Icon, Input, Note, NOTE_FG, Pill, Row, Sec, Step, Tile, Txt, ic, tileFg, type Tone } from '../ui';
import { amountText, isBusinessOwner } from './accountParts';
import { payLine } from './bizParts';
import { BigTile, DateBox, FactRows, PlaceBlock, VisitCard, VisitHero } from './designVisits';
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
export const stateOf = (m: Match): string => m.meeting?.state ?? 'none';
export const needsYou = (m: Match, side: Side): boolean => ASKS[side].includes(stateOf(m));

export type BizTab = 'todo' | 'coming' | 'done';

/** Under which part of Interviews a business finds a match. */
export function businessTab(m: Match): BizTab {
  if (needsYou(m, 'business')) return 'todo';
  return ['selected', 'not_selected'].includes(stateOf(m)) ? 'done' : 'coming';
}

/** The interview is over, or never happened. */
const ENDED: readonly string[] = ['not_selected', 'no_show', 'not_taken', 'declined', 'cancelled'];

export type VisitTab = 'new' | 'accepted' | 'past';

/** Under which part of Interviews a job seeker finds a match: what asks for something is new, what is over is past. */
export function seekerTab(m: Match): VisitTab {
  if (needsYou(m, 'job_seeker')) return 'new';
  return ENDED.includes(stateOf(m)) ? 'past' : 'accepted';
}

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

/** The days as boxes, the weekday over the number, four in a row. */
function DayBoxes({ days, value, onPick }: { days: readonly string[]; value: string | null; onPick: (day: string) => void }) {
  return (
    <Row wrap gap={8}>
      {days.map((d) => {
        const on = d === value;
        const [week = '', number = ''] = formatDateKey(d).split(' ');
        return (
          <Pressable key={d} onPress={() => onPick(d)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={formatDateKey(d)} style={[styles.day, { borderColor: on ? C.blue : C.line, backgroundColor: on ? C.blue100 : C.white }]}>
            <Txt v="cap" w={700} center color={on ? C.blue : C.navy}>{week}</Txt>
            <Txt v="big" size={18} center color={on ? C.blue : C.navy}>{number}</Txt>
          </Pressable>
        );
      })}
    </Row>
  );
}

function TimePicker({ times, value, onChange, testID }: { times: MeetingPlans['times']; value: MeetingTime[]; onChange: (next: MeetingTime[]) => void; testID: string }) {
  const { days, clocks, open } = pickable(times);
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? days[0] ?? null;
  const has = (t: MeetingTime) => value.some((x) => x.date === t.date && x.time === t.time);
  const toggle = (t: MeetingTime) => onChange(has(t) ? value.filter((x) => !(x.date === t.date && x.time === t.time)) : value.length < times.max ? [...value, t] : value);
  return (
    <Col gap={10}>
      <Txt v="lbl">{t2('Pick 1 to {n} times that suit you', { n: times.max })}</Txt>
      <DayBoxes days={days} value={day} onPick={setPicked} />
      {day ? (
        <>
          <Txt v="lbl">Time</Txt>
          <Row wrap gap={8}>
            {clocks.filter((time) => open({ date: day, time })).map((time) => (
              <Chip key={time} label={formatShiftTime(time)} on={has({ date: day, time })} onPress={() => toggle({ date: day, time })} />
            ))}
          </Row>
        </>
      ) : null}
      {value.length > 0 ? <Txt v="small" testID={`${testID}-picked`}>{t2('Your times: {times}', { times: [...value].sort((a, b) => startsAt(a) - startsAt(b)).map(timeWords).join(' · ') })}</Txt> : null}
    </Col>
  );
}

// ------------------------------------------------------------------ business: pay for a position

const NO_REPLACEMENT = 'No replacement';

function planPoints(p: PlanOffer): string[] {
  const again = p.freeRebookings > 0 ? 'If the person does not come, one more interview is free' : null;
  const points = p.plan === 'single'
    ? ['One person, one interview', 'The next person is a new payment', NO_REPLACEMENT]
    : [
        t2('Up to {n} people for this position, one after the other', { n: p.people }),
        p.replacement ? t2('Up to {n} free replacements if they leave within {days} days', { n: p.replacement.times, days: p.replacement.days }) : null,
      ];
  return [...points, again, 'Full amount back if no interview happens in 30 days'].filter((x): x is string => x !== null);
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
      {planPoints(plan).map((line) => {
        const without = line === NO_REPLACEMENT;
        return (
          <Row key={line} gap={8} align="flex-start">
            <Icon d={without ? ic.x : ic.check} size={18} color={without ? C.grey : C.greenText} sw={2.6} />
            <Txt v="small" style={{ flex: 1 }}>{line}</Txt>
          </Row>
        );
      })}
    </Card>
  );
}

/** Said over a position's payment: what that money buys, before anyone pays. */
export function PositionTerms({ plan }: { plan: PositionPlan }) {
  return (
    <Note tone={plan === 'single' ? 'warn' : 'info'}>
      <Col gap={4}>
        <Txt v="h2" testID="position-terms">{plan === 'single' ? 'One interview' : 'With replacement'}</Txt>
        {plan === 'single' ? planPoints({ plan, freeRebookings: 0 } as PlanOffer).map((line) => <Txt key={line} v="note">{line}</Txt>) : null}
      </Col>
    </Note>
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
  const plan = match.meeting?.position?.plan;
  return (
    <Col gap={12}>
      {plan ? <PositionTerms plan={plan} /> : null}
      <AskedPayment token={asked.data.payPageToken} profileId={profile.id} canPay />
    </Col>
  );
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
  // The fee as the server names it, the same answer the home reads. Not known: the words say it without an amount.
  const home = useQuery({ queryKey: queryKeys.home(profile.id), queryFn: () => api.home(profile.id), enabled: accepted && m.needs.payment });
  const fee = home.data?.kind === 'job_seeker' ? home.data.payment.amountPaise : 0;
  const amount = fee > 0 ? amountText(fee) : null;
  // The bank is being looked at: nobody is asked for the same money again.
  const checking = home.data?.kind === 'job_seeker' && home.data.payment.status === 'confirming';
  // The ID check comes before the fee: nobody pays and then finds that the check did not pass.
  const next = m.needs.idWithTeam ? 'team' : m.needs.idCheck ? 'id' : m.needs.payment ? 'pay' : null;
  return (
    <Col gap={12}>
      {!accepted ? (
        <>
          <Txt v="lbl">Pick the time you can go</Txt>
          {m.timesOffered.map((time) => (
            <Btn key={time} label={`${formatDayIst(time)}, ${formatTimeIst(time)}`} variant="line" d={ic.cal} disabled={busy} onPress={() => accept.mutate(time)} testID={`${id}-time-${time}`} />
          ))}
        </>
      ) : (
        <Col>
          {m.timeChosen ? (
            <Step color={C.green}>
              <Txt v="small" w={700} testID={`${id}-chosen`}>{t2('You picked {when}.', { when: whenIst(m.timeChosen) })}</Txt>
            </Step>
          ) : null}
          <Step color={next === 'id' || next === 'team' ? C.orange : C.green} last={!m.needs.payment} title={next === 'id' || next === 'team' ? 'ID check' : 'ID check done'}>
            {next === 'team' ? (
              <Note tone="info"><Txt v="note" color={NOTE_FG.info} testID={`${id}-id-team`}>Our team is looking at the ID you sent. Your time has stopped until they finish, so you lose nothing. We tell you in Alerts.</Txt></Note>
            ) : next === 'id' ? (
              <Col gap={10}>
                <Txt v="small" muted>Next: your ID check. It comes before the fee, so you never pay before it is done.</Txt>
                <Btn label="Do my ID check" onPress={() => nav.go('J9Verify', { pay: '1' })} testID={`${id}-id`} />
              </Col>
            ) : null}
          </Step>
          {m.needs.payment ? (
            <Step color={next === 'pay' ? C.orange : C.inputLine} last title="Confirm your interview" muted={next !== 'pay'}>
              {next === 'pay' ? (
                <Col gap={10}>
                  <Txt v="small" muted>
                    {checking
                      ? 'Your payment is being checked. Do not pay again.'
                      : amount === null
                      ? 'Last step: confirm your interview by paying the interview fee. You pay it once, and it covers up to 3 interviews.'
                      : t2('You pay {amount} once, GST included. It covers up to 3 interviews.', { amount })}
                  </Txt>
                  <Btn label={checking ? 'See my payment' : 'Confirm your interview'} variant={checking ? 'line' : 'primary'} onPress={() => nav.go('P1Pay')} testID={`${id}-pay`} />
                </Col>
              ) : null}
            </Step>
          ) : null}
          {next === null ? <Txt v="small">Everything is done. The interview is being fixed.</Txt> : null}
        </Col>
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

/** A fixed interview of a match in the shape of the journey, for the interview page: only what the match itself holds. */
export function visitOf(m: Match): JourneyEntry | null {
  const startsAt = m.meeting?.startsAt ?? null;
  if (!m.place || !startsAt || stateOf(m) !== 'booked') return null;
  return {
    id: `match:${m.key}`, kind: 'interview_booked', at: startsAt, trade: m.job.roleTitle ?? (m.job.trade || null), area: m.job.area ?? m.place.area,
    salaryMinPaise: m.job.salaryMinPaise, salaryMaxPaise: m.job.salaryMaxPaise, salaryPeriod: m.job.salaryPeriod === 'daily' ? 'daily' : 'monthly',
    startsAt, replyDueAt: null, businessName: m.place.name, address: m.place.address, latitude: m.place.latitude, longitude: m.place.longitude,
    result: null, resultReason: null, selectedSalaryPaise: null, joiningDate: null, hit: false, interviewId: null, canReply: false,
    canAskTimeChange: false, timeChangeRequested: false, cancelReason: null, newStartsAt: null,
  };
}

function Fixed({ side, match, now }: { side: Side; match: Match; now: number }) {
  const nav = useNav();
  const phone = useSupport().phone;
  const id = `match-${match.key}`;
  const p = match.place;
  const map = p ? mapUrl(p) : null;
  const startsAt = match.meeting?.startsAt ?? null;
  const at: Record<string, string> = startsAt ? { at: startsAt } : {};
  const left = leftWords(startsAt, now);
  return (
    <Col gap={12}>
      {startsAt && side === 'job_seeker' ? <VisitHero startsAt={startsAt} kind={null} now={now} testID={`${id}-when`} /> : null}
      {startsAt && side === 'business' ? (
        <Card variant="soft" row testID={`${id}-when`}>
          <DateBox iso={startsAt} />
          <Col grow gap={2}>
            <Txt v="big">{formatTimeIst(startsAt)}</Txt>
            {left ? <Txt v="small" muted>{t2('Starts {left}', { left })}</Txt> : null}
          </Col>
        </Card>
      ) : null}
      {side === 'job_seeker' && p ? (
        <PlaceBlock name={asTyped(p.name)} address={p.address ?? p.area} contact={p.contactPerson} pin={p.latitude !== null && p.longitude !== null ? { latitude: p.latitude, longitude: p.longitude } : null} onDirections={map ? () => openUrl(map) : undefined} directionsID={`${id}-map`} />
      ) : null}
      {phone ? (
        <>
          <Btn label="Call through Laboura" variant="green" d={ic.phone} onPress={() => openUrl(callUrl(phone))} testID={`${id}-call`} />
          <Txt v="tiny" muted center>{side === 'business' ? 'Our team answers and connects you to the person. Numbers are not shown.' : 'Our team answers and connects you to the business. Numbers are not shown.'}</Txt>
        </>
      ) : null}
      {side === 'job_seeker' ? <Btn label="Change the time" variant="line" onPress={() => nav.go('J6Interview', at)} testID={`${id}-change`} /> : null}
      <Btn label="I have a problem" variant="ghost" onPress={() => nav.go('Q3InterviewIssues', { for: side, ...at })} testID={`${id}-issue`} />
    </Col>
  );
}

const REASONS: readonly { key: string; words: string }[] = [
  { key: 'skills', words: 'Skills do not fit' },
  { key: 'experience', words: 'Not enough experience' },
  { key: 'salary_expectation', words: 'Wants more salary' },
  { key: 'other', words: 'Another reason' },
];

/** One answer as a row to tap, with its icon. */
function Option({ d, tone, title, sub, on, disabled, onPress, testID }: { d: string; tone: Tone; title: string; sub: string; on: boolean; disabled: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ selected: on, disabled }} testID={testID} style={[styles.option, { borderColor: on ? C.blue : C.line, backgroundColor: on ? '#F1F6FE' : C.white }]}>
      <Tile small tone={tone}>
        <Icon d={d} size={20} color={tileFg(tone)} sw={2.2} />
      </Tile>
      <Col gap={2} grow>
        <Txt v="small" w={700}>{title}</Txt>
        <Txt v="tiny" muted>{sub}</Txt>
      </Col>
    </Pressable>
  );
}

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
      <Option d={ic.check} tone="green" title="Selected" sub={business ? 'You agreed on the pay and the first day.' : 'The business wants you to join.'} on={asking === 'selected'} disabled={busy} onPress={() => setAsking('selected')} testID={`${id}-selected`} />
      <Option d={ic.x} tone="blue" title="Not selected" sub={business ? 'Tell us why, in one tap.' : 'This gives you no warning.'} on={asking === 'not_selected'} disabled={busy} onPress={() => setAsking('not_selected')} testID={`${id}-not-selected`} />
      {business ? <Option d={ic.warn} tone="red" title="The person did not come" sub="If the person says they came, our team checks first." on={asking === 'no_show'} disabled={busy} onPress={() => setAsking('no_show')} testID={`${id}-no-show`} /> : null}
      {business && asking === 'selected' ? (
        <>
          <Input label="Monthly pay you agreed" prefix="₹" value={pay} onChangeText={(text) => setPay(text.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" testID={`${id}-salary`} />
          <Txt v="lbl">When does the person start?</Txt>
          <DayBoxes days={days} value={day} onPick={setDay} />
        </>
      ) : null}
      {business && asking === 'not_selected' ? <Txt v="lbl">Reason</Txt> : null}
      {business && asking === 'not_selected' ? <Row wrap gap={8}>{REASONS.map((r) => <Chip key={r.key} label={r.words} on={reason === r.key} onPress={() => setReason(r.key)} />)}</Row> : null}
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
      return side === 'business' ? w('Both said yes', 'green', 'Pick a time and pay for this position. Then the interview is fixed.') : w('Both said yes', 'green', 'The business picks the interview times next. You pay nothing now.');
    case 'waiting_business':
      return w('Both said yes', 'green', 'The business picks the interview times next. You pay nothing now.');
    case 'waiting_payment':
      return w('Waiting for payment', 'amber', 'The person hears about the interview after your payment is found in the bank.');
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
      return w('Selected', 'green', side === 'business' ? 'This position is filled. They show under Your staff.' : 'Congratulations! Laboura tells you the next step for joining.');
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

/** The box a sentence of a match stands in, by the colour of its status. */
const NOTE_OF: Record<Tone, 'ok' | 'warn' | 'info' | 'bad' | null> = { green: 'ok', orange: 'warn', amber: 'warn', blue: 'info', red: 'bad', grey: null, white: null };

function jobOf(match: Match): string {
  return t2Join([match.job.trade, match.job.roleTitle !== match.job.trade ? match.job.roleTitle : null], ' · ') || t2('Job');
}
function payOf(match: Match): string | null {
  return payLine({ salaryMinPaise: match.job.salaryMinPaise, salaryMaxPaise: match.job.salaryMaxPaise, salaryPeriod: match.job.salaryPeriod === 'daily' ? 'daily' : 'monthly' });
}

/** The four parts of an interview that came from Interested on both sides. */
const MATCH_STEPS = ['Interested', 'Both yes', 'Interview', 'Result'] as const;

/** A match as My jobs draws it: the job, how far it got, and one tap to the card where the next step is done. */
export function MatchVisit({ match, now, onPress, testID }: { match: Match; now: number; onPress: () => void; testID: string }) {
  const words = matchWords('job_seeker', match, now);
  const state = stateOf(match);
  const ended = ENDED.includes(state) || state === 'selected';
  const done = state === 'selected' || state === 'not_selected' ? 4 : ['answer_due', 'waiting_other_answer', 'check'].includes(state) ? 3 : 2;
  const startsAt = match.meeting?.startsAt ?? match.meeting?.timeChosen ?? null;
  const name = match.place?.name;
  return (
    <VisitCard
      pill={words.pill}
      tone={words.tone}
      title={[jobOf(match), name].filter(Boolean).join(' · ')}
      sub={t2Join([match.job.area, payOf(match)], ' · ')}
      steps={{ names: MATCH_STEPS, done, ended }}
      notes={[startsAt ? whenIst(startsAt) : null, words.body].filter((x): x is string => x !== null)}
      quiet={ENDED.includes(state)}
      onPress={onPress}
      testID={testID}
    />
  );
}

/** The money-back promise of a paid position, counted from the day it was paid until an interview takes place. */
function MoneyBackClock({ back, id }: { back: MoneyBack; id: string }) {
  const nav = useNav();
  const over = back.daysLeft === 0;
  return (
    <View style={{ gap: 8 }} testID={`${id}-money-back`}>
      <Between>
        <Row gap={8} style={{ flexShrink: 1 }}>
          <Icon d={ic.clock} size={18} color={over ? C.orangeText : C.blue} sw={2} />
          <Txt v="small" w={700} style={{ flexShrink: 1 }}>Money back</Txt>
        </Row>
        <Txt v="small" w={700} color={over ? C.orangeText : C.blue}>{over ? t2('{n} days over', { n: back.days }) : t2(back.daysLeft === 1 ? '1 day left' : '{n} days left', { n: back.daysLeft })}</Txt>
      </Between>
      <Bar pct={((back.days - back.daysLeft) / back.days) * 100} />
      <Txt v="tiny" muted>
        {over
          ? t2('Paid on {date}. No interview happened, so you can ask for the full amount back.', { date: formatDayIst(back.paidAt) })
          : t2('Paid on {date}. If no interview happens by {until}, you get the full amount back.', { date: formatDayIst(back.paidAt), until: formatDayIst(back.until) })}
      </Txt>
      {over ? <Btn label="Ask for my money back" variant="line" size="sm" onPress={() => nav.go('X2Help')} testID={`${id}-money-back-ask`} /> : null}
    </View>
  );
}

function MatchCard({ side, profile, match, now, first = true }: { side: Side; profile: ProfileSummary; match: Match; now: number; first?: boolean }) {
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
  const job = jobOf(match);
  const pay = payOf(match);
  const ended = ENDED.includes(state);
  const booked = state === 'booked';
  // A new interview is told as the business's wish, with its facts in rows; after that the card is named after the job.
  const asked = side === 'job_seeker' && state === 'waiting_seeker';
  const area = match.job.area;
  const left = side === 'job_seeker' && (asked || state === 'accepted') ? leftWords(m?.payBy ?? null, now) : null;
  const canPick = side === 'business' && ['none', 'not_taken', 'declined', 'no_show', 'cancelled'].includes(state);
  const canLetGo = side === 'business' && owner && ['waiting_payment', 'needs_times', 'waiting_seeker'].includes(state);

  let body: ReactNode = null;
  if (!owner && needsYou(match, side)) body = <Txt v="small" muted>Only the owner of the business can do this.</Txt>;
  else if (side === 'business' && canPick) body = open ? <PickThisPerson profile={profile} match={match} /> : <Btn label="Pick a time" onPress={() => setOpen(true)} testID={`${id}-open`} />;
  else if (side === 'business' && state === 'waiting_payment') body = open ? <PayForPosition profile={profile} match={match} /> : <Btn label="See how to pay" onPress={() => setOpen(true)} testID={`${id}-open`} />;
  else if (side === 'business' && state === 'needs_times') body = <NewTimes profile={profile} match={match} />;
  else if (side === 'job_seeker' && (state === 'waiting_seeker' || state === 'accepted')) body = <TakeInterview profile={profile} match={match} />;
  else if (side === 'business' && state === 'selected') body = <Btn label="See your staff" variant="line" size="sm" onPress={() => nav.go('B6Staff')} testID={`${id}-staff`} />;
  else if (state === 'booked') body = <Fixed side={side} match={match} now={now} />;
  else if (state === 'answer_due') body = <HowDidItGo side={side} profile={profile} match={match} />;
  else if (side === 'job_seeker' && state === 'no_show') body = <Btn label="Ask us to check this" variant="line" onPress={() => nav.go('Q4Appeal')} testID={`${id}-appeal`} />;

  const due = needsYou(match, side);
  const note = NOTE_OF[words.tone];
  return (
    <Card variant={(due || booked) && first ? 'focus' : ended ? 'flat' : 'plain'} tone={!first ? undefined : due ? 'due' : booked ? 'good' : undefined} gap={12} testID={id}>
      {side === 'business' ? (
        <Row gap={12} align="flex-start">
          <Avatar w={52} h={58} radius={14} style={ended ? { opacity: 0.5 } : undefined} />
          <Col gap={4} grow>
            <Between style={{ flexWrap: 'wrap' }}>
              <Txt v="h2" style={{ flexShrink: 1 }}>{match.person?.name ? asTyped(match.person.name) : 'A person'}</Txt>
              <Pill tone={words.tone}>{words.pill}</Pill>
            </Between>
            {job ? <Txt v="tiny" muted>{t2Join([job, pay], ' · ')}</Txt> : null}
          </Col>
        </Row>
      ) : (
        <>
          <Between style={{ flexWrap: 'wrap' }}>
            <Pill tone={words.tone} d={left ? ic.clock : undefined}>{left ? t2(asked ? 'Reply {left}' : 'Finish {left}', { left }) : words.pill}</Pill>
            {left ? <Txt v="tiny" muted>{words.pill}</Txt> : null}
          </Between>
          <Row gap={12}>
            <BigTile tone={ended ? 'grey' : 'blue'} />
            <Col gap={4} grow>
              <Txt v="title">{asked ? (area ? t2('A business in {area} wants to meet you', { area }) : 'A business wants to meet you') : job}</Txt>
              {!asked && (area || pay) ? <Txt v="small" muted>{t2Join([area, pay], ' · ')}</Txt> : null}
            </Col>
          </Row>
          {asked ? <FactRows rows={[{ k: 'Job', v: job }, { k: 'Salary', v: pay, pay: true }]} /> : null}
        </>
      )}
      {words.body ? (
        note ? (
          <Note tone={note}><Txt v="note" color={NOTE_FG[note]}>{words.body}</Txt></Note>
        ) : (
          <Txt v="small" muted>{words.body}</Txt>
        )
      ) : null}
      {body}
      {m?.position?.moneyBack ? <MoneyBackClock back={m.position.moneyBack} id={id} /> : null}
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

/**
 * Every match of this profile, what needs an answer first. Draws nothing while the feature is off or there is no match.
 * `show`: only these matches, without the heading, for a page that sorts them itself.
 */
export function Matches({ side, profile, now, show }: { side: Side; profile: ProfileSummary | null; now: number; show?: (m: Match) => boolean }) {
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
  const wanted = show ? matches.filter(show) : matches;
  if (wanted.length === 0) return null;
  const first = [...wanted].sort((a, b) => Number(needsYou(b, side)) - Number(needsYou(a, side)));
  return (
    <>
      {show ? null : <Sec title="Both said yes" />}
      {/* A business: one card stands out, the one to do now; the job seeker's page is as it was. */}
      {first.map((m, i) => <MatchCard key={m.key} side={side} profile={profile} match={m} now={now} first={side === 'job_seeker' || i === 0} />)}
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
        <Card variant="focus" tone="due" gap={12} testID={testID}>
          <Row gap={12}>
            <BigTile tone="orange" d={answer ? ic.chat : ic.cal} />
            <Col grow gap={4}>
              <Txt v="h2">{answer ? 'How did the interview go?' : ended ? 'The interview did not happen' : side === 'business' ? 'A match is waiting for you' : 'An interview is waiting for you'}</Txt>
              <Txt v="small" muted>{answer ? 'Tell us: Selected or Not selected.' : ended ? 'You can pick a new time or another person.' : side === 'business' ? 'You and a person both said yes. See the next step.' : 'See what to do next.'}</Txt>
            </Col>
          </Row>
          <Btn label={answer ? 'Give your answer' : 'See the next step'} size="sm" block onPress={go} testID={`${testID}-go`} />
        </Card>
      ) : null}
      {fixed ? (
        <Card variant="focus" tone="good" gap={12} testID={`${testID}-fixed`}>
          <Row gap={12}>
            <BigTile tone="green" d={ic.cal} />
            <Col grow gap={4}>
              <Txt v="h2">Your interview is fixed</Txt>
              <Txt v="small" muted>{asTyped([whenIst(fixed.meeting!.startsAt!), who].filter(Boolean).join(' · '))}</Txt>
            </Col>
          </Row>
          <Btn label="See the details" variant="line" size="sm" block onPress={go} testID={`${testID}-fixed-go`} />
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  day: { flexGrow: 1, flexBasis: '21%', maxWidth: '25%', minHeight: 64, borderWidth: 2, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 8, paddingHorizontal: 4 },
  option: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 2, borderRadius: 18, padding: 14 },
});

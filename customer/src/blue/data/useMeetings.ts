import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { interestQueryKeys } from '@/api/interest';
import { meetingQueryKeys, type FreeTime, type Match, type MeetingAnswer, type MeetingPlans, type MeetingStarted, type MeetingState, type MeetingTime, type PlanOffer, type PositionPlan } from '@/api/meetings';
import { queryKeys } from '@/api/queryClient';
import { v3bQueryKeys } from '@/api/v3b';
import { asLoad, line, toLoad, useAct, type Act, type Line, type Load, type Words } from './core';
import { switchOf, useFlags } from './useFlags';
import { LOOK_AGAIN_MS } from './usePayRequest';
import { HOUR, leftLine } from './when';

export type Side = 'job_seeker' | 'business';
/** `none`: both said yes, and the business has not picked a time yet. */
export type State = MeetingState | 'none';
export const stateOf = (m: Match): State => m.meeting?.state ?? 'none';

const ASKS: Readonly<Record<Side, readonly State[]>> = {
  job_seeker: ['waiting_seeker', 'accepted', 'answer_due'],
  business: ['none', 'waiting_business', 'waiting_payment', 'needs_times', 'answer_due', 'not_taken', 'declined', 'no_show', 'cancelled'],
};
/** This side has something to do now. */
export const needsYou = (m: Match, side: Side): boolean => ASKS[side].includes(stateOf(m));

const ENDED: readonly State[] = ['not_selected', 'no_show', 'not_taken', 'declined', 'cancelled'];
export const isEnded = (m: Match): boolean => ENDED.includes(stateOf(m));

/** B24: Waiting, Fixed, Done. `new`: both said yes and no time was sent: it belongs to "People who applied". */
export function businessTab(m: Match): 'new' | 'waiting' | 'fixed' | 'done' {
  const s = stateOf(m);
  if (s === 'none' || s === 'waiting_business') return 'new';
  if (['waiting_payment', 'needs_times', 'waiting_seeker', 'accepted'].includes(s)) return 'waiting';
  return s === 'booked' ? 'fixed' : 'done';
}

/** The nearest fixed interview that is still to come (or started in the last 3 hours). */
export const nextFixed = (matches: readonly Match[], now: number): Match | null =>
  matches
    .filter((m) => stateOf(m) === 'booked' && m.meeting?.startsAt && Date.parse(m.meeting.startsAt) > now - 3 * HOUR)
    .sort((a, b) => Date.parse(a.meeting?.startsAt ?? '') - Date.parse(b.meeting?.startsAt ?? ''))[0] ?? null;

/** J34: a time less than an hour from another fixed interview cannot be picked; the other interview, to say why. */
export function clash(time: string, matches: readonly Match[], own: string): Match | null {
  const at = Date.parse(time);
  return matches.find((m) => m.meeting?.id !== own && stateOf(m) === 'booked' && m.meeting?.startsAt && Math.abs(Date.parse(m.meeting.startsAt) - at) < HOUR) ?? null;
}

/** The first name, or "A person" before the server gave one. */
export const firstName = (m: Match): string => m.person?.name.split(' ')[0] || 'A person';

export interface StateWords {
  title: Line;
  body: Line | null;
  tone: 'good' | 'warn' | 'info' | 'bad' | 'quiet';
}

/** Where a match stands, in words; the clock itself is `leftLine(m.meeting?.payBy, now)` (null: no limit runs). Nothing says "paid", "checked" or "selected" before the server does. */
export function stateWords(m: Match, side: Side, now: number): StateWords {
  const business = side === 'business';
  const left = leftLine(m.meeting?.payBy, now);
  const w = (title: string, tone: StateWords['tone'], body: string | Line | null = null): StateWords => ({ title: line(title), tone, body: typeof body === 'string' ? line(body) : body });
  switch (stateOf(m)) {
    case 'none':
    case 'waiting_business':
      return business ? w('Both said yes', 'good', 'Pick a time and pay for this position. Then the interview is fixed.') : w('Both said yes', 'good', 'The business now gives the interview times.');
    case 'waiting_payment':
      return w('Waiting for payment', 'warn', 'The person hears about the interview after your payment is found in the bank.');
    case 'needs_times':
      return w('Pick new times', 'warn', 'The times you picked have passed. You do not pay again.');
    case 'waiting_seeker':
      return business ? w('Waiting for the person', 'info', 'Without an answer in time you pick someone else, and you do not pay again.') : w('Pick your interview time', 'warn', left ? 'After your time is over, the business can choose someone else.' : null);
    case 'accepted':
      return business ? w('Waiting for the person', 'info') : w('Almost there', 'warn', left ? 'After your time is over, the business can choose someone else.' : null);
    case 'booked':
      return w('Interview fixed', 'good');
    case 'answer_due':
      return w('How did it go?', 'warn');
    case 'waiting_other_answer':
      return w('Your answer is saved', 'info', business ? 'Waiting for the person to answer.' : 'We ask the business too.');
    case 'check':
      return w('Our team asks you both', 'warn', 'The two answers are not the same, so our team calls both sides.');
    case 'selected':
      return w('Selected', 'good');
    case 'not_selected':
      return w('Not selected', 'quiet');
    case 'no_show':
      return w('Did not come', 'bad', business ? 'You can pick a new time or another person.' : 'You missed this interview. If this is wrong, tell us.');
    case 'not_taken':
      return w('Not taken', 'quiet', business ? 'The person did not take the interview in time. You do not pay again for this position.' : 'The time to take this interview is over.');
    case 'declined':
      return w('Said no', 'quiet', business ? 'The person said no. You do not pay again for this position.' : null);
    case 'cancelled':
      return w('Cancelled', 'quiet', 'This interview does not happen.');
    default:
      return w('Being updated', 'quiet', 'Message us to know where this stands.');
  }
}

export const MEETING_WORDS: Words = {
  MEETING_CHANGED: 'This changed meanwhile. Look at it again.',
  MEETING_NOT_FOUND: 'This changed meanwhile. Look at it again.',
  POSITION_LOCKED: 'You already picked someone for this position. Finish that interview, or let that person go, and then pick the next one.',
  CHECK_FIRST: 'One short check comes first. Nothing is paid before it.',
  AGREEMENT_NEEDED: 'Sign the business agreement first. Then you can fix interviews.',
  PERSON_NOT_AVAILABLE: 'This person cannot take another interview now. Pick someone else.',
  FIRST_HIRE_NOT_USED: ['You already paid a first hire fee, and Laboura will use it. Do not pay again. Message us.', true],
  NO_LONGER_SUITABLE: 'This is not possible any more: the vacancy or the match is closed.',
  VALIDATION_FAILED: 'Please check what you picked and try again.',
};

/** Everything a step of an interview changes is asked again. */
export function useMeetingsChanged(profileId: string): () => void {
  const client = useQueryClient();
  return () => {
    const keys = [meetingQueryKeys.matches(profileId), queryKeys.home(profileId), queryKeys.payments(profileId), v3bQueryKeys.hiring(profileId), v3bQueryKeys.staff(profileId), queryKeys.journey(profileId), interestQueryKeys.jobs(profileId), interestQueryKeys.counts(profileId), ['meeting-plans', profileId]];
    for (const queryKey of keys) void client.invalidateQueries({ queryKey });
  };
}

export interface MeetingsNow extends Load<Match[]> {
  matches: Match[];
  /** A job seeker's match is found by the vacancy, a business's also by the person's ref. */
  find: (by: { meetingId?: string; vacancyId?: string; ref?: string }) => Match | null;
  /** Job seeker: one of `timesOffered`, exactly as it came. True: fixed at once; else `needs` says what is left. */
  accept: Act<[meetingId: string, time: string], boolean>;
  /** Job seeker: no. It is never a hit. `reason`: one of DECLINE_REASONS, only with `flags.appRequests` (else it is not kept, so do not ask). */
  decline: Act<[meetingId: string, reason?: string], void>;
  /** "None of these times suit me", only when `meeting.canSendFreeTimes`; else tell our team (`useTeamMessage`). */
  sendFreeTimes: Act<[meetingId: string, freeTimes: FreeTime[]], { teamCalls: boolean }>;
  /** Both: what came of it, once. A business's `selected` needs the pay and the first day, and cannot be changed after. */
  answer: Act<[meetingId: string, answer: MeetingAnswer], void>;
  /** Business: new times while `waiting_payment` or `needs_times`. */
  offerTimes: Act<[meetingId: string, times: MeetingTime[]], void>;
  /** Business: lets the person go before it is fixed. */
  cancel: Act<[meetingId: string], void>;
  changed: () => void;
}

/** The pairs where both said yes, and every step up to the result. */
export function useMeetings(profileId: string): MeetingsNow {
  const api = useCustomerApi();
  const now = useFlags();
  const on = switchOf(now, 'meetings');
  const query = useQuery({
    queryKey: meetingQueryKeys.matches(profileId),
    queryFn: () => api.matches(profileId),
    enabled: on === true && profileId !== '',
    refetchOnMount: 'always',
    // A payment or an ID check moves a match on without a tap: look again while one is awaited.
    refetchInterval: (q) => (q.state.data?.some((m) => m.meeting?.state === 'waiting_payment' || m.meeting?.state === 'accepted') ? LOOK_AGAIN_MS : false),
  });
  const changed = useMeetingsChanged(profileId);
  const options = { words: MEETING_WORDS, after: changed };
  const load = asLoad<Match[]>(query, { on, ready: profileId !== '', reason: 'Interviews in the app open here soon' });
  const matches = load.data ?? [];
  return {
    ...load,
    matches,
    find: ({ meetingId, vacancyId, ref }) => matches.find((m) => (meetingId ? m.meeting?.id === meetingId : m.vacancyId === vacancyId && (!ref || m.person?.ref === ref))) ?? null,
    accept: useAct((meetingId: string, time: string) => api.acceptMeeting(profileId, meetingId, time), options),
    decline: useAct((meetingId: string, reason?: string) => api.declineMeeting(profileId, meetingId, now.flags.appRequests ? reason : undefined), options),
    sendFreeTimes: useAct((meetingId: string, freeTimes: FreeTime[]) => api.sendFreeTimes(profileId, meetingId, freeTimes), options),
    answer: useAct((meetingId: string, answer: MeetingAnswer) => api.answerMeeting(profileId, meetingId, answer), options),
    offerTimes: useAct((meetingId: string, times: MeetingTime[]) => api.offerMeetingTimes(profileId, meetingId, times), options),
    cancel: useAct((meetingId: string) => api.cancelMeeting(profileId, meetingId), options),
    changed,
  };
}

// ------------------------------------------------------------------ the plan, the times and the payment of one person

/** What comes before "Pay", in this order. Null: pay, or only the times when the position is covered. */
export type BeforePay = 'shop_photo' | 'shop_proof' | 'shop_call' | 'vacancy_check' | 'stopped' | 'agreement' | 'payments_off' | null;

export function beforePay(p: MeetingPlans): BeforePay {
  const check = { photo: 'shop_photo', proof: 'shop_proof', call: 'shop_call', vacancy: 'vacancy_check', failed: 'stopped', blocked: 'stopped', done: null } as const;
  const first = check[p.check];
  if (first) return first;
  if (!p.agreementSigned) return 'agreement';
  return !p.covered && !p.paymentsOn ? 'payments_off' : null;
}

/** What a plan gives, line by line, with the server's numbers. */
export function planPoints(p: PlanOffer): Line[] {
  const again = p.freeRebookings > 0 ? [line(p.freeRebookings === 1 ? 'If the person does not come, one more interview is free' : 'If the person does not come, {n} more interviews are free', { n: p.freeRebookings })] : [];
  if (p.plan === 'single') return [line('For one person'), line('If the person does not take the interview, you pick another one on the same payment'), line('No replacement'), ...again];
  return [
    line('Up to {n} people for this position, one after the other', { n: p.people }),
    ...(p.replacement ? [line('Up to {n} free replacements if they leave within {days} days', { n: p.replacement.times, days: p.replacement.days })] : []),
    ...again,
  ];
}

/** "15% of ₹20,000, the highest pay in your vacancy"; null on the fixed fee, and when the server did not say. */
export const basisLine = (p: PlanOffer): Line | null =>
  p.feePercent && p.salaryBasisPaise ? line('{percent}% of {pay}, the highest pay in your vacancy', { percent: p.feePercent, pay: `₹${Math.round(p.salaryBasisPaise / 100).toLocaleString('en-IN')}` }) : null;

export interface PlansNow extends Load<MeetingPlans> {
  before: BeforePay;
  /** One to `times.max` times, and the plan (not needed when `covered`). Sent again it answers the same meeting and payment. */
  start: Act<[input: { plan?: PositionPlan; times: MeetingTime[] }], MeetingStarted>;
  /** The open payment of a person already picked: give `payPageToken` to `usePayRequest`. */
  payment: Load<MeetingStarted>;
}

/** B20 to B23 for one person: prices, what comes first, the times, and the payment request. */
export function useMeetingPlans(profileId: string, vacancyId: string, ref: string, { picked = false }: { /** The match is `waiting_payment`: its payment is asked too. */ picked?: boolean } = {}): PlansNow {
  const api = useCustomerApi();
  const now = useFlags();
  const on = switchOf(now, 'meetings');
  const ready = profileId !== '' && vacancyId !== '' && ref !== '';
  const changed = useMeetingsChanged(profileId);
  const query = useQuery({ queryKey: meetingQueryKeys.plans(profileId, vacancyId, ref), queryFn: () => api.meetingPlans(profileId, vacancyId, ref), enabled: on === true && ready, refetchOnMount: 'always', retry: false });
  const asked = useQuery({ queryKey: ['meeting-payment', profileId, vacancyId, ref], queryFn: () => api.startMeeting(profileId, vacancyId, ref, {}), enabled: on === true && ready && picked, retry: false, gcTime: 0 });
  const load = toLoad(query, (p: MeetingPlans) => p, { on, ready, words: MEETING_WORDS, reason: 'Interviews in the app open here soon' });
  return {
    ...load,
    before: load.data ? beforePay(load.data) : null,
    start: useAct(
      async ({ plan, times }: { plan?: PositionPlan; times: MeetingTime[] }) => {
        if (times.length === 0) throw new Error('no time picked');
        return api.startMeeting(profileId, vacancyId, ref, { times, ...(load.data?.covered ? {} : { plan }) });
      },
      { words: MEETING_WORDS, after: changed },
    ),
    payment: asLoad<MeetingStarted>(asked, { on, ready: ready && picked, words: MEETING_WORDS }),
  };
}

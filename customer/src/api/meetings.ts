/**
 * Paid interviews in the app (contract §26, 26 Dec 2026): the pairs where both said Interested, and what comes next for each.
 * The server may have it switched off: GET /config `appInterviews` is then false or missing, and the calls answer 404.
 *
 * Only the fields below are read. Names and the place come from the server only once an interview is fixed; a phone
 * number never comes, and anything else a server might send is dropped here.
 */
import type { ApiClient } from './client';
import type { ShopCheckState } from './shopCheck';

export type MeetingState =
  | 'waiting_business' | 'waiting_payment' | 'needs_times' | 'waiting_seeker' | 'accepted' | 'booked' | 'answer_due' | 'waiting_other_answer'
  | 'check' | 'selected' | 'not_selected' | 'no_show' | 'not_taken' | 'declined' | 'cancelled' | 'other';
const STATES: readonly MeetingState[] = [
  'waiting_business', 'waiting_payment', 'needs_times', 'waiting_seeker', 'accepted', 'booked', 'answer_due', 'waiting_other_answer',
  'check', 'selected', 'not_selected', 'no_show', 'not_taken', 'declined', 'cancelled',
];

/** single = the fixed fee, one person; full = the percent of the pay, more people one by one, with replacement. */
export type PositionPlan = 'single' | 'full';

/** The parts of a day a person can be free in, and the reasons for a no to an interview (contract §30.7). */
export const DAY_PARTS = ['morning', 'afternoon', 'evening'] as const;
export const DECLINE_REASONS = ['better_pay', 'too_far', 'by_mistake', 'other'] as const;

export interface Meeting {
  id: string;
  state: MeetingState;
  timesOffered: string[];
  timeChosen: string | null;
  payBy: string | null;
  startsAt: string | null;
  /** What the job seeker still has to do before the interview is fixed. */
  needs: { payment: boolean; idCheck: boolean; /** Another ID is with Laboura's team: his hours stop. */ idWithTeam: boolean };
  /** The business owner only: what was bought for this position, so the pay page can say it. */
  position?: { plan: PositionPlan; totalPaise: number | null; paid: boolean };
  /** `needs_times` because none suited: when the person is free, with the hours of each part. */
  freeTimes?: (FreeTime & { from: string; to: string })[];
  /** "None of these times suit me" has its own way here (switch `appRequests`). */
  canSendFreeTimes?: boolean;
}

export type DayPart = (typeof DAY_PARTS)[number];
export interface FreeTime { date: string; part: DayPart }

export interface Match {
  /** One key for the pair on this screen. */
  key: string;
  vacancyId: string;
  job: { trade: string; roleTitle: string | null; area: string | null; salaryMinPaise: number | null; salaryMaxPaise: number | null; salaryPeriod: string | null };
  /** For a business: the first name, and the full name once the interview is fixed. */
  person: { ref: string; name: string; /** Both only after this business paid for this person, and only while the person allows it. */ fullName?: string | null; photoUrl?: string | null } | null;
  /** For a job seeker, once the interview is fixed. */
  place: { name: string; address: string | null; area: string | null; contactPerson: string | null; latitude: number | null; longitude: number | null; /** The shop's picture, once the interview is fixed. */ photoUrl?: string | null } | null;
  meeting: Meeting | null;
  /** The business picked this person, who had not applied. */
  invited?: boolean;
}

export interface PlanOffer {
  plan: PositionPlan;
  feePaise: number;
  gstPaise: number;
  totalPaise: number;
  gstPercent: number;
  /** The percent taken, and of which monthly pay (paise); null on the fixed fee, and from an older server. */
  feePercent?: number | null;
  salaryBasisPaise?: number | null;
  people: number;
  freeRebookings: number;
  replacement: { days: number; times: number } | null;
}

export interface MeetingPlans {
  /** This position is already paid for and has room: nothing to pay. */
  covered: { peopleLeft: number; plan?: PositionPlan | null } | null;
  plans: PlanOffer[];
  /** The shop check (contract §27); `vacancy`: an unusual vacancy our team still looks at. All before any payment. */
  check: ShopCheckState | 'vacancy';
  agreementSigned: boolean;
  paymentsOn: boolean;
  /** Hours the job seeker has to answer. */
  seekerHours: number;
  times: { max: number; notBefore: string; from: string; to: string };
}

/** A day and a clock time in India: "2026-12-29" and "11:30". */
export interface MeetingTime { date: string; time: string }

export interface MeetingStarted { meetingId: string; state: MeetingState; amountPaise: number | null; payPageToken: string | null }

export interface MeetingAnswer {
  /** `did_not_happen`: nothing is recorded against anyone, and our team looks at it (servers with §30.7). */
  answer: 'selected' | 'not_selected' | 'no_show' | 'did_not_happen';
  reason?: string;
  salaryPaise?: number;
  joiningDate?: string;
}

export interface MeetingsApi {
  matches(profileId: string): Promise<Match[]>;
  meetingPlans(profileId: string, vacancyId: string, ref: string): Promise<MeetingPlans>;
  /** Picks the person. Sent again for the same person it answers the same meeting and payment. */
  startMeeting(profileId: string, vacancyId: string, ref: string, body: { plan?: PositionPlan; times?: MeetingTime[] }): Promise<MeetingStarted>;
  offerMeetingTimes(profileId: string, meetingId: string, times: MeetingTime[]): Promise<void>;
  cancelMeeting(profileId: string, meetingId: string): Promise<void>;
  /** True when the interview is fixed at once. */
  acceptMeeting(profileId: string, meetingId: string, time: string): Promise<boolean>;
  /** `reason`: one of DECLINE_REASONS; an older server takes none and keeps none. */
  declineMeeting(profileId: string, meetingId: string, reason?: string): Promise<void>;
  /** POST …/meetings/:id/free-times. `teamCalls`: no time was found twice, so our team calls both. */
  sendFreeTimes(profileId: string, meetingId: string, freeTimes: FreeTime[]): Promise<{ teamCalls: boolean }>;
  answerMeeting(profileId: string, meetingId: string, answer: MeetingAnswer): Promise<void>;
}

export const meetingQueryKeys = {
  matches: (profileId: string) => ['matches', profileId] as const,
  plans: (profileId: string, vacancyId: string, ref: string) => ['meeting-plans', profileId, vacancyId, ref] as const,
};

const CHECKS: readonly MeetingPlans['check'][] = ['done', 'photo', 'proof', 'call', 'vacancy', 'failed', 'blocked'];
type Wire = Record<string, unknown>;
const rec = (v: unknown): Wire => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Wire) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const toState = (v: unknown): MeetingState => STATES.find((x) => x === v) ?? 'other';

function toFreeTime(raw: unknown): (FreeTime & { from: string; to: string })[] {
  const t = rec(raw);
  const date = str(t.date);
  const part = DAY_PARTS.find((x) => x === t.part);
  return date && part ? [{ date: date.slice(0, 10), part, from: str(t.from) ?? '', to: str(t.to) ?? '' }] : [];
}

function toMeeting(raw: unknown): Meeting | null {
  const m = rec(raw);
  const id = str(m.id);
  if (!id) return null;
  const needs = rec(m.needs);
  return {
    id,
    state: toState(m.state),
    timesOffered: list(m.timesOffered).flatMap((x) => str(x) ?? []),
    timeChosen: str(m.timeChosen),
    payBy: str(m.payBy),
    startsAt: str(m.startsAt),
    needs: { payment: needs.payment === true, idCheck: needs.idCheck === true, idWithTeam: needs.idWithTeam === true },
    ...(Array.isArray(m.freeTimes) && m.freeTimes.length > 0 ? { freeTimes: list(m.freeTimes).flatMap(toFreeTime) } : {}),
    ...(m.canSendFreeTimes === true ? { canSendFreeTimes: true } : {}),
    ...(m.plan === 'single' || m.plan === 'full' ? { position: { plan: m.plan, totalPaise: num(m.totalPaise), paid: m.paid === true } } : {}),
  };
}

export function toMatches(raw: unknown): Match[] {
  return list(rec(raw).matches).flatMap((row): Match[] => {
    const r = rec(row);
    const vacancyId = str(r.vacancyId);
    if (!vacancyId) return [];
    const job = rec(r.job);
    const person = rec(r.person);
    const place = rec(r.business);
    const ref = str(person.ref);
    const placeName = str(place.name);
    return [{
      key: ref ?? vacancyId,
      vacancyId,
      job: { trade: str(job.trade) ?? '', roleTitle: str(job.roleTitle), area: str(job.area), salaryMinPaise: num(job.salaryMinPaise), salaryMaxPaise: num(job.salaryMaxPaise), salaryPeriod: str(job.salaryPeriod) },
      person: ref ? { ref, name: str(person.name) ?? '', ...(str(person.fullName) ? { fullName: str(person.fullName) } : {}), ...(str(person.photoUrl) ? { photoUrl: str(person.photoUrl) } : {}) } : null,
      place: placeName ? { name: placeName, address: str(place.address), area: str(place.area), contactPerson: str(place.contactPerson), latitude: num(place.latitude), longitude: num(place.longitude), ...(str(place.photoUrl) ? { photoUrl: str(place.photoUrl) } : {}) } : null,
      meeting: toMeeting(r.meeting),
      ...(r.invited === true ? { invited: true } : {}),
    }];
  });
}

export function toPlans(raw: unknown): MeetingPlans {
  const w = rec(raw);
  const covered = rec(w.covered);
  const times = rec(w.times);
  return {
    covered: num(covered.peopleLeft) === null ? null : { peopleLeft: num(covered.peopleLeft)!, ...(covered.plan === 'single' || covered.plan === 'full' ? { plan: covered.plan } : {}) },
    plans: list(w.plans).flatMap((row): PlanOffer[] => {
      const p = rec(row);
      const total = num(p.totalPaise);
      if ((p.plan !== 'single' && p.plan !== 'full') || total === null || total <= 0) return [];
      const replacement = rec(p.replacement);
      return [{
        plan: p.plan, feePaise: num(p.feePaise) ?? 0, gstPaise: num(p.gstPaise) ?? 0, totalPaise: total, gstPercent: num(p.gstPercent) ?? 0,
        feePercent: num(p.feePercent), salaryBasisPaise: num(p.salaryBasisPaise),
        people: num(p.people) ?? 1, freeRebookings: num(p.freeRebookings) ?? 0,
        replacement: num(replacement.days) === null ? null : { days: num(replacement.days)!, times: num(replacement.times) ?? 0 },
      }];
    }),
    check: CHECKS.find((x) => x === w.check) ?? 'done',
    agreementSigned: w.agreementSigned === true,
    paymentsOn: w.paymentsOn === true,
    seekerHours: num(w.seekerHours) ?? 24,
    times: { max: num(times.max) ?? 3, notBefore: str(times.notBefore) ?? '', from: str(times.from) ?? '10:30', to: str(times.to) ?? '18:00' },
  };
}

export function liveMeetingsApi({ api, profilePath }: { api: ApiClient; profilePath: (profileId: string) => string }): MeetingsApi {
  const enc = encodeURIComponent;
  const pair = (p: string, v: string, ref: string) => `${profilePath(p)}/vacancies/${enc(v)}/matches/${enc(ref)}`;
  const meeting = (p: string, id: string) => `${profilePath(p)}/meetings/${enc(id)}`;
  return {
    matches: async (p) => toMatches(await api.get<unknown>(`${profilePath(p)}/matches`)),
    meetingPlans: async (p, v, ref) => toPlans(await api.get<unknown>(`${pair(p, v, ref)}/plans`)),
    startMeeting: async (p, v, ref, body) => {
      const w = rec(await api.post<unknown>(`${pair(p, v, ref)}/meeting`, body));
      const payment = rec(w.payment);
      return { meetingId: str(w.meetingId) ?? '', state: toState(w.state), amountPaise: num(payment.amountPaise), payPageToken: str(payment.payPageToken) };
    },
    offerMeetingTimes: async (p, id, times) => void (await api.post<unknown>(`${meeting(p, id)}/times`, { times })),
    cancelMeeting: async (p, id) => void (await api.delete<unknown>(meeting(p, id))),
    acceptMeeting: async (p, id, time) => rec(await api.post<unknown>(`${meeting(p, id)}/accept`, { time })).booked === true,
    declineMeeting: async (p, id, reason) => void (await api.post<unknown>(`${meeting(p, id)}/decline`, ...(reason ? [{ reason }] : []))),
    sendFreeTimes: async (p, id, freeTimes) => ({ teamCalls: rec(await api.post<unknown>(`${meeting(p, id)}/free-times`, { freeTimes })).teamCalls === true }),
    answerMeeting: async (p, id, answer) => void (await api.post<unknown>(`${meeting(p, id)}/answer`, answer)),
  };
}

/** The pretend server (local development and tests) has no paid interviews: its config leaves them off. */
export function mockMeetingsApi(off: () => never): MeetingsApi {
  const refuse = async () => off();
  return { matches: async () => [], meetingPlans: refuse, startMeeting: refuse, offerMeetingTimes: refuse, cancelMeeting: refuse, acceptMeeting: refuse, declineMeeting: refuse, sendFreeTimes: refuse, answerMeeting: refuse };
}

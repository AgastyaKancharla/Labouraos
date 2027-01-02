import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { ApplicationJob, ApplicationsAnswer } from '@/api/blue';
import type { Match } from '@/api/meetings';
import { queryKeys } from '@/api/queryClient';
import type { InterviewType, JobSeekerHome, Journey, JourneyEntry, TimeChangeRequestResult } from '@/api/types';
import type { Params, ScreenName } from '../nav';
import { asLoad, useAct, type Act, type Load, type Problem, type Words } from './core';
import { useHeldJob, type HeldJob } from './heldApply';
import { isApiError } from '@/api/errors';
import { JOB_WORDS, type Job } from './interest';
import { useFlags } from './useFlags';
import { useJobs, type JobsNow } from './useJobs';
import { stateOf, useMeetings, type MeetingsNow } from './useMeetings';
import { beforeApply } from './useSeekerPay';
import { HOUR } from './when';

/** What an application says on its row (J31, J33). */
export type AppState =
  | 'held' | 'sent' | 'invited' | 'times_coming' | 'pick_time' | 'pay_left' | 'id_left' | 'id_with_team' | 'being_fixed' | 'booked' | 'how_was_it'
  | 'waiting_answer' | 'check' | 'selected' | 'joined' | 'not_selected' | 'no_show' | 'not_taken' | 'declined' | 'cancelled' | 'moved' | 'closed' | 'offer' | 'updating';

export interface Application {
  key: string;
  state: AppState;
  /** What asks for something, what is on its way, and what is over. */
  group: 'now' | 'waiting' | 'done';
  /** The page its next step is on; null: words only. */
  to: { name: ScreenName; params?: Params } | null;
  job: { trade: string; roleTitle: string | null; area: string | null; salaryMinPaise: number | null; salaryMaxPaise: number | null; salaryPeriod: string | null };
  jobId: string | null;
  startsAt: string | null;
  /** When the person's own time ends; null = no limit runs. */
  payBy: string | null;
  /** Only once an interview is fixed. */
  business: string | null;
  interviewType: InterviewType | null;
  selected: { salaryPaise: number | null; joiningDate: string | null } | null;
  match: Match | null;
  entry: JourneyEntry | null;
}

const GROUP: Readonly<Record<AppState, Application['group']>> = {
  held: 'now', invited: 'now', pick_time: 'now', pay_left: 'now', id_left: 'now', how_was_it: 'now', offer: 'now', booked: 'now',
  sent: 'waiting', times_coming: 'waiting', id_with_team: 'waiting', being_fixed: 'waiting', waiting_answer: 'waiting', check: 'waiting', updating: 'waiting',
  selected: 'done', joined: 'done', not_selected: 'done', no_show: 'done', not_taken: 'done', declined: 'done', cancelled: 'done', moved: 'done', closed: 'done',
};

function fromMatch(m: Match): { state: AppState; page: ScreenName | null } {
  const needs = m.meeting?.needs;
  switch (stateOf(m)) {
    case 'none':
    case 'waiting_business':
    case 'waiting_payment':
    case 'needs_times':
      return { state: 'times_coming', page: 'J33b-Waiting' };
    case 'waiting_seeker':
      return { state: 'pick_time', page: 'J33-ApplicationStatus' };
    case 'accepted':
      if (needs?.idWithTeam) return { state: 'id_with_team', page: 'J28-IdChecking' };
      if (needs?.payment) return { state: 'pay_left', page: 'J20-Pay499' };
      return needs?.idCheck ? { state: 'id_left', page: 'J26-IdCard' } : { state: 'being_fixed', page: 'J33-ApplicationStatus' };
    case 'booked':
      return { state: 'booked', page: 'J33c-Booked' };
    case 'answer_due':
      return { state: 'how_was_it', page: 'J37-HowDidItGo' };
    case 'waiting_other_answer':
      return { state: 'waiting_answer', page: 'J39-Selected' };
    case 'check':
      return { state: 'check', page: 'J39-Selected' };
    case 'selected':
      return { state: 'selected', page: 'J39-Selected' };
    case 'not_selected':
      return { state: 'not_selected', page: 'J38-NotSelected' };
    case 'no_show':
      return { state: 'no_show', page: 'J42-Hits' };
    case 'not_taken':
      return { state: 'not_taken', page: null };
    case 'declined':
      return { state: 'declined', page: null };
    case 'cancelled':
      return { state: 'cancelled', page: null };
    default:
      return { state: 'updating', page: null };
  }
}

/** A step of the journey that staff made; null when it is not an application ("profile sent"). */
function fromEntry(e: JourneyEntry, now: number): { state: AppState; page: ScreenName | null } | null {
  switch (e.kind) {
    case 'shared':
      return null;
    case 'offer':
      return e.canReply ? { state: 'offer', page: 'J34-PickTime' } : { state: 'not_taken', page: null };
    case 'offer_declined':
      return { state: 'declined', page: null };
    case 'offer_no_reply':
      return { state: 'not_taken', page: null };
    case 'interview_booked':
      // Over, and nobody has given the result: staff ask for it, the app does not.
      return e.startsAt && Date.parse(e.startsAt) < now - 3 * HOUR ? { state: 'waiting_answer', page: null } : { state: 'booked', page: 'J35-Interview' };
    case 'interview_done':
      return e.result === 'selected' ? { state: 'selected', page: 'J39-Selected' } : e.result === 'not_selected' ? { state: 'not_selected', page: 'J38-NotSelected' } : { state: 'waiting_answer', page: null };
    case 'interview_missed':
      return { state: 'no_show', page: 'J42-Hits' };
    case 'interview_cancelled':
      return { state: 'cancelled', page: null };
    case 'interview_rescheduled':
      return { state: 'moved', page: null };
    case 'joined':
      return { state: 'joined', page: 'J39-Selected' };
  }
}

const ms = (iso: string | null | undefined): number => (iso ? Date.parse(iso) || 0 : 0);

/** A business is named only from a fixed interview on: the server's rule, kept here as well. */
const mayName = (e: JourneyEntry): boolean => !['shared', 'offer', 'offer_declined', 'offer_no_reply'].includes(e.kind);

interface Sources {
  held: HeldJob | null;
  jobs: readonly Job[];
  matches: readonly Match[];
  journey: Journey | null;
  home: JobSeekerHome | null;
  now: number;
  /** The server's own list (`payToApply`): kept applications and results that nothing else tells. */
  server?: ApplicationsAnswer | null;
}

const RESULT: Readonly<Record<string, AppState>> = { selected: 'selected', not_selected: 'not_selected', no_show: 'no_show', not_taken: 'not_taken', you_said_no: 'declined', not_now: 'not_taken', job_closed: 'closed' };

/**
 * "My Applications", joined from what the server has: the applications and invites of the job list, the matches, and the interviews
 * staff booked (plan 1.3). An interview that is both a match and a step of the journey shows once. What asks for something is first.
 */
export function buildApplications({ held, jobs, matches, journey, home, now, server = null }: Sources): Application[] {
  const rows: Application[] = [];
  const matched = new Set(matches.map((m) => m.vacancyId));
  const add = (row: Omit<Application, 'group' | 'selected' | 'match' | 'entry' | 'interviewType'> & Partial<Application>) => rows.push({ selected: null, match: null, entry: null, interviewType: null, ...row, group: GROUP[row.state] });
  const jobOf = (j: Job) => ({ trade: j.trade, roleTitle: j.roleTitle, area: j.area, salaryMinPaise: j.salaryMinPaise, salaryMaxPaise: j.salaryMaxPaise, salaryPeriod: 'monthly' });
  const none = { startsAt: null, payBy: null, business: null };
  const kept = new Set<string>();
  const cardOf = (j: ApplicationJob | null) => ({ trade: j?.trade ?? '', roleTitle: j?.roleTitle ?? null, area: j?.area ?? null, salaryMinPaise: j?.salaryMinPaise ?? null, salaryMaxPaise: j?.salaryMaxPaise ?? null, salaryPeriod: 'monthly' });
  for (const a of server?.applications ?? []) {
    if (matched.has(a.jobId)) continue;
    if (a.stage === 'held') {
      kept.add(a.jobId);
      const page = home ? beforeApply(home) : null;
      add({ key: `held:${a.jobId}`, state: 'held', jobId: a.jobId, job: cardOf(a.job), to: { name: page ?? 'J17-JobDetails', params: { job: a.jobId } }, ...none });
    } else if (a.stage === 'result' && a.result && ['not_taken', 'you_said_no', 'not_now', 'job_closed'].includes(a.result)) {
      // Selected, not selected and not coming stand in the matches or the journey already.
      kept.add(a.jobId);
      add({ key: `job:${a.jobId}`, state: RESULT[a.result] ?? 'updating', jobId: a.jobId, job: cardOf(a.job), to: null, ...none });
    } else if (a.stage === 'sent' && !jobs.some((j) => j.id === a.jobId)) {
      kept.add(a.jobId);
      add({ key: `job:${a.jobId}`, state: 'sent', jobId: a.jobId, job: cardOf(a.job), to: { name: 'J33b-Waiting', params: { job: a.jobId } }, ...none });
    }
  }

  if (held && !server && !matched.has(held.jobId)) {
    const job = jobs.find((j) => j.id === held.jobId);
    if (!job || job.interest === 'none' || job.interest === 'other_side') {
      const page = home ? beforeApply(home) : null;
      add({ key: `held:${held.jobId}`, state: 'held', jobId: held.jobId, job: job ? jobOf(job) : { trade: '', roleTitle: null, area: null, salaryMinPaise: null, salaryMaxPaise: null, salaryPeriod: null }, to: { name: page ?? 'J17-JobDetails', params: { job: held.jobId } }, ...none });
    }
  }
  for (const j of jobs) {
    if (matched.has(j.id) || kept.has(j.id) || (!server && held?.jobId === j.id && j.interest !== 'you' && j.interest !== 'both')) continue;
    if (j.interest === 'other_side') add({ key: `job:${j.id}`, state: 'invited', jobId: j.id, job: jobOf(j), to: { name: 'J44-BusinessWantsYou', params: { job: j.id } }, ...none });
    if (j.interest === 'you') add({ key: `job:${j.id}`, state: 'sent', jobId: j.id, job: jobOf(j), to: { name: 'J33b-Waiting', params: { job: j.id } }, ...none });
    if (j.interest === 'both') add({ key: `job:${j.id}`, state: 'times_coming', jobId: j.id, job: jobOf(j), to: { name: 'J33b-Waiting', params: { job: j.id } }, ...none });
  }
  const times = new Set<number>();
  for (const m of matches) {
    const { state, page } = fromMatch(m);
    const startsAt = m.meeting?.startsAt ?? m.meeting?.timeChosen ?? null;
    if (m.meeting?.startsAt) times.add(ms(m.meeting.startsAt));
    const done = state === 'selected' ? (journey?.entries.find((e) => e.kind === 'interview_done' && e.result === 'selected' && ms(e.startsAt) === ms(m.meeting?.startsAt)) ?? null) : null;
    add({
      key: `match:${m.key}:${m.meeting?.id ?? ''}`, state, jobId: m.vacancyId, match: m, job: m.job, startsAt, payBy: m.meeting?.payBy ?? null, business: m.place?.name ?? null,
      to: page ? { name: page, params: { job: m.vacancyId, ...(m.meeting ? { meeting: m.meeting.id } : {}) } } : null,
      selected: state === 'selected' ? { salaryPaise: done?.selectedSalaryPaise ?? null, joiningDate: done?.joiningDate ?? null } : null,
    });
  }
  for (const e of journey?.entries ?? []) {
    const said = fromEntry(e, now);
    if (!said || (e.startsAt && times.has(ms(e.startsAt)))) continue;
    // Joining is the second step of the same job, never a second job.
    if (e.kind === 'interview_done' && e.result === 'selected' && journey?.entries.some((x) => x.kind === 'joined' && x.businessName === e.businessName)) continue;
    add({
      key: `entry:${e.id}`, state: said.state, jobId: null, entry: e, interviewType: e.interviewType ?? null, startsAt: e.startsAt, payBy: e.canReply ? e.replyDueAt : null, business: mayName(e) ? e.businessName : null,
      job: { trade: e.trade ?? '', roleTitle: null, area: e.area, salaryMinPaise: e.salaryMinPaise, salaryMaxPaise: e.salaryMaxPaise, salaryPeriod: e.salaryPeriod },
      to: said.page ? { name: said.page, params: e.interviewId ? { interview: e.interviewId } : {} } : null,
      selected: said.state === 'selected' || said.state === 'joined' ? { salaryPaise: e.selectedSalaryPaise, joiningDate: e.joiningDate } : null,
    });
  }
  const order = { now: 0, waiting: 1, done: 2 } as const;
  const soon = (a: Application): number => (a.group === 'done' ? -ms(a.startsAt ?? a.entry?.at) : ms(a.payBy) || ms(a.startsAt) || Number.MAX_SAFE_INTEGER);
  return rows.map((row, i) => ({ row, i })).sort((a, b) => order[a.row.group] - order[b.row.group] || soon(a.row) - soon(b.row) || a.i - b.i).map((x) => x.row);
}

const OFFER_WORDS: Words = {
  NOT_ALLOWED: 'This offer can no longer be answered here. Message us and we will help.',
  VALIDATION_FAILED: 'This cannot be changed here now. Message us and we will help.',
};

/** GET …/journey: staff-booked interviews, results, joining, hits and the 30 days. */
export function useJourney(profileId: string): Load<Journey> {
  const api = useCustomerApi();
  return asLoad<Journey>(useQuery({ queryKey: queryKeys.journey(profileId), queryFn: () => api.journey(profileId), enabled: profileId !== '' }), { ready: profileId !== '' });
}

/** What `applyTo` did: sent, or the page that comes first. The job is kept and goes when everything is done. */
export type Applied = { sent: true; both: boolean } | { sent: false; to: ScreenName };

export interface ApplicationsNow extends Load<Application[]> {
  all: Application[];
  held: HeldJob | null;
  /** Apply, or "Yes, I want this job". The one way to apply from any page. */
  applyTo: Act<[jobId: string], Applied>;
  /** After the ID check: sends the kept application. Null: nothing was kept, or it cannot go yet. */
  sendHeld: Act<[], Applied | null>;
  dropHeld: () => Promise<void>;
  /** J32: jobs whose business said yes, the best paid first; empty on an older server. */
  compare: string[];
  /** Kept applications that could not go in the end: say it once. */
  notSent: ApplicationsAnswer['notSent'];
  /** Takes an application back, kept or sent, as long as the business has not said yes. */
  takeBack: Act<[jobId: string], void>;
  /**
   * Yes or no to an offer staff made. A "no" that counts as a hit is refused first with `error.code` CONFIRM_HIT (`hitsOf(error)`):
   * show it, and send again with `confirmHit`.
   */
  replyOffer: Act<[interviewId: string, answer: 'yes' | 'no', confirmHit?: boolean], Journey>;
  /** A request to our team for a staff-booked interview; nothing changes by itself. */
  askNewTime: Act<[interviewId: string, text?: string], TimeChangeRequestResult>;
  jobs: JobsNow;
  meetings: MeetingsNow;
  journey: Load<Journey>;
}

/** The two numbers of a 409 CONFIRM_HIT. */
export function hitsOf(problem: Problem | null): { now: number; max: number } | null {
  if (problem?.code !== 'CONFIRM_HIT') return null;
  const cause = problem.cause as { field?: (name: string) => unknown };
  const [now, max] = [cause.field?.('hitsNow'), cause.field?.('hitsMax')];
  return typeof now === 'number' && typeof max === 'number' ? { now, max } : null;
}

export function useApplications(profileId: string, { home, now = Date.now() }: { home: JobSeekerHome | null; now?: number }): ApplicationsNow {
  const api = useCustomerApi();
  const client = useQueryClient();
  const jobs = useJobs(profileId);
  const meetings = useMeetings(profileId);
  const journey = useJourney(profileId);
  const { held, hold, drop } = useHeldJob(profileId);
  const { flags } = useFlags();
  const queryKey = ['applications', profileId] as const;
  const listQuery = useQuery({ queryKey, queryFn: () => api.applications(profileId), enabled: flags.payToApply && flags.jobs && profileId !== '' });
  const server = flags.payToApply ? (listQuery.data ?? null) : null;
  const refresh = () => {
    void client.invalidateQueries({ queryKey });
    for (const queryKey of [queryKeys.journey(profileId), queryKeys.home(profileId)]) void client.invalidateQueries({ queryKey });
  };
  /** Sends it, and forgets the kept one. A job that is gone is forgotten too: it can never be sent. */
  const sendNow = async (jobId: string): Promise<Applied> => {
    const answer = await jobs.apply.run(jobId);
    if (!answer.ok) {
      const cause = answer.problem?.cause;
      if (held?.jobId === jobId && answer.problem?.code === 'NO_LONGER_SUITABLE') await drop();
      throw cause ?? new Error('already sending');
    }
    if (held?.jobId === jobId) await drop();
    void client.invalidateQueries({ queryKey });
    meetings.changed();
    return { sent: true, both: answer.value === 'both' };
  };
  const applyTo = useAct(
    async (jobId: string): Promise<Applied> => {
      const first = home ? beforeApply(home) : null;
      if (flags.payToApply) {
        // The server keeps the application and sends it by itself; 409 says what comes first.
        try {
          return await sendNow(jobId);
        } catch (err) {
          const code = isApiError(err) ? err.code : null;
          void client.invalidateQueries({ queryKey });
          if (code === 'PAY_FIRST' || code === 'ID_FIRST' || code === 'PERMISSION_FIRST') return { sent: false, to: first ?? (code === 'ID_FIRST' ? 'J26-IdCard' : 'J20-Pay499') };
          throw err;
        }
      }
      if (!first) return sendNow(jobId);
      await hold(jobId);
      return { sent: false, to: first };
    });
  const sendHeld = useAct(async (): Promise<Applied | null> => (held && home && !beforeApply(home) ? sendNow(held.jobId) : null));

  const all = buildApplications({ held, jobs: jobs.jobs, matches: meetings.matches, journey: journey.data, home, now, server });
  // Each list may be switched off or fail by itself: the others still show.
  const parts = [jobs, meetings, journey].filter((part) => part.available);
  const error = parts.length > 0 && parts.every((part) => part.error) ? (parts[0]?.error ?? null) : null;
  const loading = parts.some((part) => part.loading);
  return {
    data: loading && all.length === 0 ? null : all,
    all,
    loading: loading && all.length === 0,
    error,
    refreshing: parts.some((part) => part.refreshing),
    available: true,
    reason: null,
    retry: () => parts.filter((part) => part.error).forEach((part) => part.retry()),
    held,
    applyTo: { ...applyTo, error: applyTo.error && jobs.apply.error ? jobs.apply.error : applyTo.error },
    sendHeld: { ...sendHeld, error: sendHeld.error && jobs.apply.error ? jobs.apply.error : sendHeld.error },
    dropHeld: drop,
    compare: server?.compare ?? [],
    notSent: server?.notSent ?? [],
    takeBack: useAct(
      async (jobId: string) => {
        if (held?.jobId === jobId) await drop();
        if (flags.payToApply) await api.takeBackApplication(profileId, jobId);
        else if (jobs.jobs.find((j) => j.id === jobId)?.interest === 'you') await api.takeBackInterestInJob(profileId, jobId);
      },
      { words: JOB_WORDS, after: () => { refresh(); jobs.retry(); } },
    ),
    replyOffer: useAct((interviewId: string, answer: 'yes' | 'no', confirmHit?: boolean) => api.replyToOffer(profileId, interviewId, { answer, ...(confirmHit ? { confirmHit } : {}) }), {
      words: { ...OFFER_WORDS, CONFIRM_HIT: 'Saying no to this offer counts as a hit.' },
      after: refresh,
    }),
    askNewTime: useAct((interviewId: string, text?: string) => api.askInterviewTimeChange(profileId, interviewId, text), { words: OFFER_WORDS, after: refresh }),
    jobs,
    meetings,
    journey,
  };
}

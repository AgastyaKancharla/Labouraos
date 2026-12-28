import { istDateKey } from '../../../lib/format/date';

export type SubjectType = 'job_seeker' | 'business' | 'referral';
export type CallKind = 'dialled' | 'received' | 'missed';
export type LogFilter = 'all' | CallKind;
export type DayFilter = 'today' | 'yesterday' | 'fortnight';

export interface RecentCall {
  id: string;
  /** Older answers leave it out: then the direction says it. */
  kind?: CallKind;
  direction: 'inbound' | 'outbound';
  status: string;
  answered: boolean;
  durationSec: number | null;
  at: string;
  subjectType: SubjectType | null;
  subjectId: string | null;
  name: string | null;
  personCode: string | null;
  /** The last 4 digits of a number we do not have; never the number. */
  last4?: string | null;
  /** The whole number as the server lets this viewer see it (owner, 17 Dec 2026). */
  phone?: string | null;
  canRedial?: boolean;
  canRegister?: boolean;
  hasRecording?: boolean;
  needsOutcome?: boolean;
  /** 28 Dec 2026: the saved outcome, in words. */
  outcomeLabel?: string | null;
  /** Answered and over, with no outcome saved. */
  outcomeDue?: boolean;
  /** An unanswered dialled call: when it is due again. */
  retryAt?: string | null;
  /** A missed call that was returned (GET /call-tab/missed-log). */
  calledBackAt?: string | null;
}

export const kindOf = (r: RecentCall): CallKind => r.kind ?? (r.direction === 'inbound' ? 'received' : 'dialled');
export const isDue = (r: RecentCall): boolean => kindOf(r) !== 'missed' && Boolean(r.outcomeDue ?? r.needsOutcome);
export const inProgress = (r: RecentCall): boolean => ['initiated', 'ringing', 'in_progress', 'answered'].includes(r.status);

export function onDay(at: string, day: DayFilter, now: Date = new Date()): boolean {
  if (day === 'fortnight') return true;
  return istDateKey(at) === istDateKey(day === 'today' ? now : new Date(now.getTime() - 24 * 60 * 60_000));
}

export interface Standing {
  /** Missed calls from them since we last talked: the red (n) beside the name. */
  waiting: number;
  /** Their missed calls were returned: when, and the call that did it (when it is in this log). */
  returned: { at: string | null; by: RecentCall | null } | null;
  /** Answered calls still without an outcome, oldest first. */
  due: RecentCall[];
  /** The newest answered call that has its outcome. */
  done: RecentCall | null;
  /** A dialled call nobody picked up, to be tried again. */
  retry: RecentCall | null;
  needsAction: boolean;
}

/** Where one person stands now. `calls` is the whole history with them, newest first. */
export function standingOf(calls: RecentCall[]): Standing {
  const t = (r: RecentCall) => Date.parse(r.at);
  const ours = calls.filter((r) => kindOf(r) !== 'missed');
  const talk = ours.find((r) => r.answered) ?? null;
  const newest = ours[0] ?? null;
  const unanswered = newest && kindOf(newest) === 'dialled' && !newest.answered && !inProgress(newest) ? newest : null;
  const missed = calls.filter((r) => kindOf(r) === 'missed');
  // Waiting: rang after we last talked, and not closed by a call back (a call back nobody picked up does not clear it).
  const waiting = missed.filter((m) => (!talk || t(m) > t(talk)) && (!m.calledBackAt || Boolean(unanswered && t(unanswered) > t(m)))).length;
  const last = missed[0] ?? null;
  let returned: Standing['returned'] = null;
  if (last && waiting === 0) {
    // The first time we talked after their newest ring.
    const by = [...ours].reverse().find((r) => r.answered && t(r) > t(last)) ?? null;
    returned = { at: by?.at ?? last.calledBackAt ?? null, by };
  }
  const due = ours.filter(isDue).reverse();
  const done = ours.find((r) => r.answered && r.outcomeLabel) ?? null;
  const retry = unanswered && (!talk || t(unanswered) > t(talk)) ? unanswered : null;
  return { waiting, returned, due, done, retry, needsAction: Boolean(waiting || retry || due.length) };
}

import { callerKey } from './group';

export type SubjectType = 'job_seeker' | 'business' | 'referral';
export type CallKind = 'dialled' | 'received' | 'missed';
export type LogFilter = 'all' | CallKind;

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

/**
 * Missed calls nobody has called back: after the ring there is no call from us to that person, picked up or not, and no
 * talk when they rang again. The person's next missed call counts again.
 */
export function notCalledBack(rows: RecentCall[]): RecentCall[] {
  const last = new Map<string, number>();
  for (const r of rows) {
    if (kindOf(r) === 'missed' || (kindOf(r) === 'received' && !r.answered)) continue;
    const key = callerKey(r);
    last.set(key, Math.max(last.get(key) ?? 0, Date.parse(r.at)));
  }
  return rows.filter((r) => kindOf(r) === 'missed' && !r.calledBackAt && Date.parse(r.at) > (last.get(callerKey(r)) ?? 0));
}

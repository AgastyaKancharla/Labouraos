import type { WaitingFor } from './contact-split';

/**
 * "Needs us now" (owner, 27 Dec 2026): the people nobody of ours has attended, right now, ALL days (not only the days chosen on
 * Home). A person is here when their WhatsApp chat waits for a person's reply, or a missed call of theirs is not called back, or
 * both; a person in both is counted ONCE. Counts of people only: no rupees. Every number is the length of the list it opens
 * (`filterNeeds`), so the strip and its list can never disagree. Nothing here reads a database.
 */
export interface NeedPerson {
  /** The last 10 digits. */
  id: string;
  phone: string | null;
  name: string | null;
  /** Since when they have waited: the oldest of their waiting chat and their open missed calls. */
  since: Date;
  /** Their chat waits for a person's reply. */
  chat: boolean;
  /** A missed call of theirs is not called back. */
  missed: boolean;
  kind: 'job_seeker' | 'business' | null;
  record: { type: 'job_seeker' | 'business'; id: string; code: string } | null;
}

/** all = everyone waiting; chat = chats waiting; missed = missed-call people not called back; both = in both lists. */
export const NEEDS_FILTERS = ['all', 'chat', 'missed', 'both'] as const;
export type NeedsFilter = (typeof NEEDS_FILTERS)[number];

export function needWaitingFor(p: Pick<NeedPerson, 'chat' | 'missed'>): WaitingFor {
  return p.chat && p.missed ? 'both' : p.chat ? 'reply' : 'call_back';
}

/** THE count for the strip: the strip's numbers and the list are this one function. Oldest wait first. */
export function filterNeeds(people: readonly NeedPerson[], f: NeedsFilter = 'all'): NeedPerson[] {
  return people
    .filter((p) => f === 'all' || (f === 'chat' && p.chat) || (f === 'missed' && p.missed) || (f === 'both' && p.chat && p.missed))
    .sort((a, b) => a.since.getTime() - b.since.getTime() || a.id.localeCompare(b.id));
}

export interface NeedsUsNow {
  /** People waiting on us: chats + missedCalls - both. */
  total: number;
  /** People whose chat waits for a reply. */
  chats: number;
  /** People with a missed call not called back. */
  missedCalls: number;
  /** People in both of the two lines above (counted once in the total). */
  both: number;
  /** When the longest-waiting person began to wait; null when nobody waits. */
  oldestSince: string | null;
}

export function needsUsNow(people: readonly NeedPerson[]): NeedsUsNow {
  const all = filterNeeds(people, 'all');
  return {
    total: all.length,
    chats: filterNeeds(people, 'chat').length,
    missedCalls: filterNeeds(people, 'missed').length,
    both: filterNeeds(people, 'both').length,
    oldestSince: all.length ? all[0].since.toISOString() : null,
  };
}

/** One row of the list the strip opens (GET /ceo/scoreboard/contacts?needs=all). No rupees. */
export interface NeedRow {
  id: string;
  phone: string | null;
  name: string | null;
  since: string;
  waitingFor: WaitingFor;
  kind: 'job_seeker' | 'business' | null;
  record: { type: 'job_seeker' | 'business'; id: string; code: string } | null;
}

export const toNeedRow = (p: NeedPerson): NeedRow => ({ id: p.id, phone: p.phone, name: p.name, since: p.since.toISOString(), waitingFor: needWaitingFor(p), kind: p.kind, record: p.record });

/**
 * CEO Home section 2 "Agents" (approved design, 28 Dec 2026). Pure: one list of rows per agent and per number, and every number
 * is the length of its list, so a number always equals the list it opens. Nothing here reads a database (agents.read.ts does).
 */

export const AGENT_CELLS = [
  'given',
  'called',
  'picked_up',
  'not_picked_up',
  'not_called_yet',
  'rang',
  'picked',
  'ring_missed',
  'job_seekers',
  'businesses',
  'pay_job_seekers',
  'pay_businesses',
  'chats_given',
  'replied',
  'need_reply',
] as const;
export type AgentCell = (typeof AGENT_CELLS)[number];

/** One person, call or chat behind a number. Never a full phone number. */
export interface AgentItem {
  code: string | null;
  name: string | null;
  last4: string | null;
  at: string;
}

export interface AgentFacts {
  staffId: string;
  code: string;
  name: string;
  active: boolean;
  /** Login not set up yet (pending_invite): listed like an active agent. */
  pending?: boolean;
  /** Login switched off: no row of their own; what they did in the days stays in the Total. */
  off?: boolean;
  loggedIn: boolean;
  /** Calls made, calls to her picked up and replies typed in the days (registrations are counted from the lists). */
  callsMade: number;
  typedReplies: number;
  replyMinutes: number[];
  /** Rings were being recorded in these days; without it "Rang her" and "She missed" are unknown, not zero. */
  ringsRecorded?: boolean;
  lists: Record<AgentCell, AgentItem[]>;
}

export interface AgentNumbers {
  missed: { given: number; called: number; pickedUp: number; notPickedUp: number; notCalledYet: number; connectPercent: number | null };
  /** `rang` and `missed` are null for days before rings were recorded per agent. */
  live: { rang: number | null; picked: number; missed: number | null };
  registered: { jobSeekers: number; businesses: number };
  paymentsTaken: { jobSeekers: number; businesses: number };
  chats: { given: number; replied: number; replyMedianMinutes: number | null; needReply: number };
}

export interface AgentRow extends AgentNumbers {
  staffId: string;
  code: string;
  name: string;
  loggedIn: boolean;
  worked: boolean;
}

export const emptyLists = (): Record<AgentCell, AgentItem[]> => Object.fromEntries(AGENT_CELLS.map((c) => [c, [] as AgentItem[]])) as Record<AgentCell, AgentItem[]>;

export const connectPercent = (pickedUp: number, called: number): number | null => (called > 0 ? Math.round((pickedUp * 100) / called) : null);

export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return Math.round(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
}

export function agentRow(f: AgentFacts): AgentRow {
  const n = (cell: AgentCell) => f.lists[cell].length;
  const registered = n('job_seekers') + n('businesses');
  return {
    staffId: f.staffId,
    code: f.code,
    name: f.name,
    loggedIn: f.loggedIn,
    worked: f.loggedIn && f.callsMade + n('picked') + f.typedReplies + registered > 0,
    missed: {
      given: n('given'),
      called: n('called'),
      pickedUp: n('picked_up'),
      notPickedUp: n('not_picked_up'),
      notCalledYet: n('not_called_yet'),
      connectPercent: connectPercent(n('picked_up'), n('called')),
    },
    live: { rang: f.ringsRecorded ? n('rang') : null, picked: n('picked'), missed: f.ringsRecorded ? n('ring_missed') : null },
    registered: { jobSeekers: n('job_seekers'), businesses: n('businesses') },
    paymentsTaken: { jobSeekers: n('pay_job_seekers'), businesses: n('pay_businesses') },
    chats: { given: n('chats_given'), replied: n('replied'), replyMedianMinutes: median(f.replyMinutes), needReply: n('need_reply') },
  };
}

/** Who counts: active and not-yet-signed-in agents, and anyone else with something in these days (their work is in the Total); by name. */
export function agentsToShow(facts: readonly AgentFacts[]): AgentFacts[] {
  const busy = (f: AgentFacts) => {
    const row = agentRow(f);
    return f.loggedIn || f.callsMade + f.typedReplies + (row.live.rang ?? 0) + row.live.picked + row.registered.jobSeekers + row.registered.businesses + row.paymentsTaken.jobSeekers + row.paymentsTaken.businesses + row.chats.given > 0;
  };
  return facts.filter((f) => f.active || f.pending || busy(f)).sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
}

export function agentsTotal(rows: readonly AgentRow[]): AgentNumbers {
  const sum = (pick: (r: AgentRow) => number) => rows.reduce((s, r) => s + pick(r), 0);
  const pickedUp = sum((r) => r.missed.pickedUp);
  const called = sum((r) => r.missed.called);
  return {
    missed: { given: sum((r) => r.missed.given), called, pickedUp, notPickedUp: sum((r) => r.missed.notPickedUp), notCalledYet: sum((r) => r.missed.notCalledYet), connectPercent: connectPercent(pickedUp, called) },
    live: {
      rang: rows.some((r) => r.live.rang !== null) ? sum((r) => r.live.rang ?? 0) : null,
      picked: sum((r) => r.live.picked),
      missed: rows.some((r) => r.live.missed !== null) ? sum((r) => r.live.missed ?? 0) : null,
    },
    registered: { jobSeekers: sum((r) => r.registered.jobSeekers), businesses: sum((r) => r.registered.businesses) },
    paymentsTaken: { jobSeekers: sum((r) => r.paymentsTaken.jobSeekers), businesses: sum((r) => r.paymentsTaken.businesses) },
    chats: { given: sum((r) => r.chats.given), replied: sum((r) => r.chats.replied), replyMedianMinutes: null, needReply: sum((r) => r.chats.needReply) },
  };
}

import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { istDateKey } from '../signup-tracker/signup-timing';
import { ownerAccountIds } from '../signup-tracker/signup-owner-accounts';
import { takesChats, takesInboundCalls } from '../staff/work-queue';
import { ShiftPolicy, beforeShiftEndAt, onShiftAt, shiftFor } from '../attendance/staff-shift';

/**
 * Who gets an inbound WhatsApp conversation or a referral partner's lead
 * (Master Guide rev 202, 21 Nov: "assigned by the software like missed calls";
 * owner decision 9 Dec 2026: the owner keeps the contact).
 *
 *   1. The person's own agent KEEPS the contact, on shift or not (assigned agent,
 *      else the registering agent; business: account agent, else lead creator).
 *      It is assigned at once and shows in their dashboard when they sign in.
 *      The own agent is skipped only when they are no longer an active call agent
 *      (left, deactivated, locked: the new agent takes over by itself) or are on a
 *      leave day (that item goes to another agent; ownership is unchanged).
 *   2. Otherwise IN TURN (owner, 17 Dec 2026) among the call agents logged in now:
 *      whoever was given one longest ago goes next (agent 1, 2, 3 ... then 1
 *      again); ties by staff code. Open items do not count.
 *   3. Nobody logged in and no own agent: it WAITS, unassigned, for the morning
 *      share-out (owner, 19 Dec 2026: "an agent forgot to log out and every chat
 *      went to her"). It was given in turn to every active call agent before.
 *   4. Morning share-out (owner, 19 Dec 2026): waiting chats are shared among the
 *      day's call agents (active, not on leave): each one who logs in gets up to
 *      his share (waiting ÷ agents, rounded up); MORNING_SHARE_WAIT_MINUTES after the
 *      company shift start, whatever is still waiting goes in turn to whoever is
 *      logged in, so an absent agent's share is not left waiting.
 *
 * "Logged in" (onShift below): the agent's attendance day is open today (signed
 * in, not logged out), is not a leave day, and his shift has not ended yet
 * (owner, 19 Dec 2026: after office hours nobody gets new chats, even if he forgot
 * to log out; 17 Dec 2026: logged in early, before his shift, he gets them),
 * whatever the status, Start of day included (owner, 19 Dec 2026).
 * An owner account (no attendance) counts while it is signed in.
 */
export interface LeadAgent {
  id: string;
  code: string;
  teamLeadId: string | null;
  onShift: boolean;
  openItems: number;
  lastAssignedAt: Date | null;
  /** A full leave day today (9 Dec 2026): the agent is not given items; their own contacts go to others for that item only. Older callers leave it out. */
  onLeave?: boolean;
  /** Now is inside the agent's shift hours on a day that is not a full leave day, signed in or not (counts the 2-hour waiting-too-long clock). Older callers leave it out. */
  inShiftWindow?: boolean;
  /**
   * An owner's own agent account (owner, 18 Dec 2026: "don't divert any chats or calls to this one … that is my account,
   * phone is not connected"). Listed (screens show it), but never handed a chat or lead by itself. Older callers leave it out.
   */
  ownerAccount?: boolean;
  /** Work queue (21 Dec 2026). Older callers leave it out = Calls and chats. */
  workQueue?: string;
  /** Morning share-out (19 Dec 2026): he already has his share of the waiting chats; skipped for waiting ones until the wait is over. */
  poolFull?: boolean;
  /** Waiting chats handed to him in this morning's share-out so far. */
  morningGiven?: number;
}

/** Chats the software gave out by turn or share (never a Team Lead's choice or an agent's take). */
export const AUTO_CHAT_REASONS = ['fair_share', 'fair_share_off_shift', 'morning_share'];

export type LeadAssignmentReason = 'own_agent' | 'fair_share' | 'fair_share_off_shift' | 'morning_share';

/** Morning share-out (owner, 19 Dec 2026): after the company shift start plus this, what still waits goes to whoever is logged in. */
export const MORNING_SHARE_WAIT_MINUTES = 45;

/** Each day agent's share of the waiting chats: (waiting now + already handed out this morning) ÷ agents, rounded up. */
export function morningShare(waiting: number, handedOut: number, dayAgents: number): number {
  if (dayAgents <= 0) return Number.POSITIVE_INFINITY;
  return Math.ceil((waiting + handedOut) / dayAgents);
}

/** An owner-assigned item untouched for this many working (shift) seconds rings the Team Lead once and is marked "waiting too long"; it never moves by itself (owner decision, 9 Dec 2026). */
export const OWNER_ESCALATION_SECONDS = 2 * 60 * 60;

function fairShareOrder(a: LeadAgent, b: LeadAgent): number {
  // In turn (owner, 17 Dec 2026): agent 1, agent 2, agent 3 ... then back to agent 1. Open items no longer count.
  const at = a.lastAssignedAt?.getTime() ?? 0;
  const bt = b.lastAssignedAt?.getTime() ?? 0;
  if (at !== bt) return at - bt;
  return a.code.localeCompare(b.code);
}

export interface PickOptions {
  /** Ignore the own agents (an older item that was moved by the first version of the 2-hour rule): fair share only. */
  skipOwner?: boolean;
  /** With nobody on shift, keep this agent when they are a candidate (so a sweep does not shuffle items). */
  keepId?: string | null;
  /** A waiting chat from the morning share-out: agents who already have their share (poolFull) are skipped. */
  fromPool?: boolean;
  /** Which queue the item belongs to: 'chats' (WhatsApp chats, the default) or 'calls' (a partner's lead needs a phone call, so it goes like a missed call). */
  queue?: 'chats' | 'calls';
  /** Inside the morning share-out wait: the pick is recorded as 'morning_share' (it counts toward the share). */
  morning?: boolean;
}

export function pickLeadAgent(
  candidates: LeadAgent[],
  ownAgentIds: Array<string | null | undefined>,
  options: PickOptions = {},
): { staffId: string; reason: LeadAssignmentReason } | null {
  candidates = candidates.filter((c) => !c.ownerAccount);
  // Work queues (owner, 21 Dec 2026): only people whose queue takes this kind of work, the person's own agent included
  // ("the queue rule beats own agent keeps the chat"). Nobody in the queue: it WAITS.
  const takes = options.queue === 'calls' ? takesInboundCalls : takesChats;
  candidates = candidates.filter((c) => takes(c.workQueue));
  if (!options.skipOwner) {
    for (const id of ownAgentIds) {
      const own = id ? candidates.find((c) => c.id === id) : undefined;
      if (own && !own.onLeave) return { staffId: own.id, reason: 'own_agent' };
    }
  }
  const working = candidates.filter((c) => !c.onLeave);
  const onShift = working.filter((c) => c.onShift && !(options.fromPool && c.poolFull));
  if (onShift.length > 0) return { staffId: [...onShift].sort(fairShareOrder)[0].id, reason: options.fromPool && options.morning ? 'morning_share' : 'fair_share' };
  // Nobody logged in (or everyone has his morning share): it waits (owner, 19 Dec 2026).
  return null;
}

/** The next free agent on shift (fewest open items first), never `excludeId`; null when nobody else is on shift. No longer used by the sweep; kept for callers. */
export function pickNextFreeAgent(candidates: LeadAgent[], excludeId: string | null): LeadAgent | null {
  const free = candidates.filter((c) => c.onShift && !c.onLeave && !c.ownerAccount && c.id !== excludeId);
  return free.length > 0 ? [...free].sort(fairShareOrder)[0] : null;
}

/** Every active call agent, with whether they are on shift now and how many open WhatsApp items they hold. */
export async function loadLeadAgents(prisma: PrismaService, now: Date, policy: ShiftPolicy): Promise<LeadAgent[]> {
  const staff = await prisma.staff.findMany({
    where: {
      role: 'call_agent',
      status: 'active',
      lockedByStaffId: null,
      OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }],
    },
    select: { id: true, code: true, teamLeadId: true, shiftStart: true, shiftEnd: true, workQueue: true },
  });
  if (staff.length === 0) return [];
  const ids = staff.map((s) => s.id);
  const today = new Date(`${istDateKey(now.getTime())}T00:00:00.000Z`);
  const [days, leaveDays, sessions, conversations, leads, lastConversation, lastLead, owners] = await Promise.all([
    prisma.attendanceDay.findMany({
      // Owner, 19 Dec 2026 ("before login they go to all, after login they go to who logged in"): an agent still in
      // Start of day counts as logged in for chats and leads (calls still wait for Active). Leaving Start of day out sent
      // every chat to the one agent who had picked Active.
      where: { staffId: { in: ids }, date: today, loginAt: { not: null }, logoutAt: null, dayType: { not: 'leave' } },
      select: { staffId: true },
    }),
    prisma.attendanceDay.findMany({
      where: { staffId: { in: ids }, date: today, dayType: 'leave', leaveHalf: null },
      select: { staffId: true },
    }),
    prisma.staffSession.findMany({
      where: { staffId: { in: ids }, revokedAt: null, expiresAt: { gt: now }, absoluteExpiresAt: { gt: now } },
      select: { staffId: true },
    }),
    prisma.whatsAppConversation.groupBy({ by: ['assignedStaffId'], where: { assignedStaffId: { in: ids }, status: 'open' }, _count: { _all: true } }),
    prisma.referralLead.groupBy({ by: ['assignedStaffId'], where: { assignedStaffId: { in: ids }, status: 'open' }, _count: { _all: true } }),
    prisma.whatsAppConversation.groupBy({ by: ['assignedStaffId'], where: { assignedStaffId: { in: ids } }, _max: { assignedAt: true } }),
    prisma.referralLead.groupBy({ by: ['assignedStaffId'], where: { assignedStaffId: { in: ids } }, _max: { assignedAt: true } }),
    ownerAccountIds(prisma, ids),
  ]);
  const onDay = new Set(days.map((d) => d.staffId));
  const onLeave = new Set(leaveDays.map((d) => d.staffId));
  const signedIn = new Set(sessions.map((s) => s.staffId));
  const open = new Map<string, number>();
  for (const row of [...conversations, ...leads]) {
    if (row.assignedStaffId) open.set(row.assignedStaffId, (open.get(row.assignedStaffId) ?? 0) + row._count._all);
  }
  const last = new Map<string, Date>();
  for (const row of [...lastConversation, ...lastLead]) {
    const at = row._max.assignedAt;
    if (!row.assignedStaffId || !at) continue;
    const before = last.get(row.assignedStaffId);
    if (!before || at > before) last.set(row.assignedStaffId, at);
  }
  return staff.map((s) => ({
    id: s.id,
    code: s.code,
    teamLeadId: s.teamLeadId,
    // Logged in today (not logged out) and inside his shift hours (owner, 19 Dec 2026; was "whatever the shift hours").
    onShift: owners.has(s.id) ? signedIn.has(s.id) : onDay.has(s.id) && beforeShiftEndAt(now, shiftFor(s, policy)),
    openItems: open.get(s.id) ?? 0,
    lastAssignedAt: last.get(s.id) ?? null,
    onLeave: onLeave.has(s.id),
    inShiftWindow: !onLeave.has(s.id) && onShiftAt(now, shiftFor(s, policy)),
    ownerAccount: owners.has(s.id),
    workQueue: s.workQueue,
  }));
}

/** The agents who look after a person: assigned agent first, then who registered them (job seeker, partner), account agent then lead creator (business). */
export async function ownAgentsOf(prisma: PrismaService, subjectType: string | null, subjectId: string | null): Promise<string[]> {
  if (!subjectType || !subjectId) return [];
  if (subjectType === 'job_seeker') {
    const row = await prisma.jobSeeker.findUnique({ where: { id: subjectId }, select: { assignedStaffId: true, registeredByStaffId: true } });
    return [row?.assignedStaffId, row?.registeredByStaffId].filter((v): v is string => Boolean(v));
  }
  if (subjectType === 'referral') {
    const row = await prisma.referral.findUnique({ where: { id: subjectId }, select: { assignedStaffId: true, registeredByStaffId: true } });
    return [row?.assignedStaffId, row?.registeredByStaffId].filter((v): v is string => Boolean(v));
  }
  if (subjectType === 'business') {
    const row = await prisma.business.findUnique({ where: { id: subjectId }, select: { accountAgentId: true, leadCreatedByStaffId: true } });
    return [row?.accountAgentId, row?.leadCreatedByStaffId].filter((v): v is string => Boolean(v));
  }
  return [];
}

/**
 * Only calls (answered or dialled) from this moment count for who a chat belongs to (owner, 28 Dec 2026: all old leads and
 * chats are parked as one cold list on the holding account). An older call never moves a chat.
 */
export const CHAT_FOLLOWS_CALLS_FROM = new Date('2026-12-28T00:00:00+05:30');

/** What the "all chats to" switch needs to know about a chat to tell who already handles the person. */
export interface ChatHolderInput {
  id: string;
  phone: string;
  subjectType: string | null;
  subjectId: string | null;
  assignedStaffId: string | null;
  assignmentReason: string | null;
}

/**
 * The call agent a chat belongs to under "all chats to". A chat of a person a call agent has called, or whose call that agent
 * took, is that agent's (owner, 24, 25 and 28 Dec 2026). Everything else goes to the chosen accounts. For each chat, the
 * active call agent (not an owner account), in this order:
 *   1. who already holds it as own_agent AND has talked with the person (the first speaker keeps, owner 25 Dec), else
 *   2. who most recently talked with the person (an answered call, placed or received), else
 *   3. who most recently dialled the number without an answer (owner, 24 Dec), else
 *   4. who already holds the chat with reason own_agent, else
 *   5. who owns the person's profile (job seeker's assigned agent, business's account agent) (owner, 23 Dec).
 * Only calls from CHAT_FOLLOWS_CALLS_FROM count. Calls are matched by the number or by the record the chat is linked to. Calls by anyone else (CEO, Team Lead, owner account,
 * inactive) and unanswered incoming calls are ignored. Open call-back (missed-call) tasks do NOT count (owner, 23 Dec 10:04).
 * A chat with nobody handling the person is left out of the map.
 */
export async function callAgentHolders(prisma: PrismaService, chats: ChatHolderInput[]): Promise<Map<string, string>> {
  const holders = new Map<string, string>();
  if (chats.length === 0) return holders;
  const agents = await prisma.staff.findMany({ where: { role: 'call_agent', status: 'active', isOwnerAccount: false }, select: { id: true } });
  const valid = new Set(agents.map((a) => a.id));
  if (valid.size === 0) return holders;

  const seekerIds = [...new Set(chats.filter((c) => c.subjectType === 'job_seeker' && c.subjectId).map((c) => c.subjectId as string))];
  const businessIds = [...new Set(chats.filter((c) => c.subjectType === 'business' && c.subjectId).map((c) => c.subjectId as string))];
  const owners = new Map<string, string>();
  for (let i = 0; i < seekerIds.length; i += 1000) {
    const rows = await prisma.jobSeeker.findMany({ where: { id: { in: seekerIds.slice(i, i + 1000) }, assignedStaffId: { in: [...valid] } }, select: { id: true, assignedStaffId: true } });
    for (const r of rows) if (r.assignedStaffId) owners.set(`job_seeker:${r.id}`, r.assignedStaffId);
  }
  for (let i = 0; i < businessIds.length; i += 1000) {
    const rows = await prisma.business.findMany({ where: { id: { in: businessIds.slice(i, i + 1000) }, accountAgentId: { in: [...valid] } }, select: { id: true, accountAgentId: true } });
    for (const r of rows) if (r.accountAgentId) owners.set(`business:${r.id}`, r.accountAgentId);
  }

  const calls = await agentCalls(prisma, chats, [...valid]);

  for (const chat of chats) {
    const call = calls.get(chat.id);
    const current = chat.assignedStaffId && chat.assignmentReason === 'own_agent' && valid.has(chat.assignedStaffId) ? chat.assignedStaffId : null;
    const talked = current && call?.talked.has(current) ? current : call?.lastTalked;
    const found = talked ?? call?.lastDialled ?? current ?? (chat.subjectType && chat.subjectId ? owners.get(`${chat.subjectType}:${chat.subjectId}`) : undefined);
    if (found) holders.set(chat.id, found);
  }
  return holders;
}

/** The number's keyed hash, or null when it cannot be made (no key): that chat is then matched by its record only. */
function hashOrNull(phone: string): string | null {
  try {
    return phoneProofHash(phone);
  } catch {
    return null;
  }
}

/** What the calls say about one chat's person: who talked with them, who talked last, and who last dialled unanswered. */
interface ChatCalls {
  talked: Set<string>;
  lastTalked?: string;
  lastDialled?: string;
}

/** Per chat, the calls of `staffIds` to or from its number or on its linked record. Batched: the sweep passes every open chat. */
async function agentCalls(prisma: PrismaService, chats: ChatHolderInput[], staffIds: string[]): Promise<Map<string, ChatCalls>> {
  const hashOf = new Map<string, string>();
  for (const chat of chats) {
    const hash = hashOrNull(chat.phone);
    if (hash) hashOf.set(chat.id, hash);
  }
  const hashes = [...new Set(hashOf.values())];
  const subjectIds = [...new Set(chats.filter((c) => c.subjectType && c.subjectId).map((c) => c.subjectId as string))];
  const wheres: Prisma.CallRecordWhereInput[] = [];
  for (let i = 0; i < hashes.length; i += 1000) wheres.push({ customerPhoneHash: { in: hashes.slice(i, i + 1000) } });
  for (let i = 0; i < subjectIds.length; i += 1000) wheres.push({ subjectId: { in: subjectIds.slice(i, i + 1000) } });

  type Call = { staffId: string; at: number; answered: boolean };
  const byHash = new Map<string, Call[]>();
  const bySubject = new Map<string, Call[]>();
  const keep = (map: Map<string, Call[]>, key: string, call: Call) => {
    const list = map.get(key);
    if (list) list.push(call);
    else map.set(key, [call]);
  };
  for (const where of wheres) {
    const rows = await prisma.callRecord.findMany({
      where: { AND: [where, { createdAt: { gte: CHAT_FOLLOWS_CALLS_FROM } }, { staffId: { in: staffIds } }, { OR: [{ direction: 'outbound' }, { direction: 'inbound', answered: true }] }] },
      select: { staffId: true, createdAt: true, answered: true, customerPhoneHash: true, subjectType: true, subjectId: true },
    });
    for (const r of rows) {
      if (!r.staffId) continue;
      const call = { staffId: r.staffId, at: r.createdAt.getTime(), answered: Boolean(r.answered) };
      if (r.customerPhoneHash) keep(byHash, r.customerPhoneHash, call);
      if (r.subjectType && r.subjectId) keep(bySubject, `${r.subjectType}:${r.subjectId}`, call);
    }
  }

  const result = new Map<string, ChatCalls>();
  for (const chat of chats) {
    const hash = hashOf.get(chat.id);
    const found = [
      ...(hash ? byHash.get(hash) ?? [] : []),
      ...(chat.subjectType && chat.subjectId ? bySubject.get(`${chat.subjectType}:${chat.subjectId}`) ?? [] : []),
    ].sort((a, b) => b.at - a.at);
    if (found.length === 0) continue;
    const talked = found.filter((c) => c.answered);
    result.set(chat.id, { talked: new Set(talked.map((c) => c.staffId)), lastTalked: talked[0]?.staffId, lastDialled: found.find((c) => !c.answered)?.staffId });
  }
  return result;
}

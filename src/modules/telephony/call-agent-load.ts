import { PrismaService } from '../../common/prisma/prisma.service';
import { ShiftPolicy, beforeShiftEndAt, onShiftAt, shiftFor, staffShift } from '../attendance/staff-shift';
import { CALL_TAKING_QUEUES } from '../staff/work-queue';
import { NOT_IN_START_OF_DAY } from '../attendance/attendance.constants';

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Start of the IST calendar day containing `at`, as a UTC instant. */
export function istDayStartUtc(at: Date): Date {
  return new Date(Math.floor((at.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS);
}

/** The IST calendar date of `at` as a @db.Date value (UTC midnight of that date). */
export function istDateValue(at: Date): Date {
  return new Date(istDayStartUtc(at).getTime() + IST_OFFSET_MS);
}

/** Minutes past IST midnight. */
export function istMinute(at: Date): number {
  return Math.floor(((at.getTime() + IST_OFFSET_MS) % DAY_MS) / 60000);
}

export function clockMinutes(hhmm: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/**
 * An agent's shift: their own shift (Builder A, attendance/staff-shift.ts),
 * else the company shift in Settings (PricingPolicy shiftStart / shiftEnd).
 */
export function shiftOf(policy: ShiftPolicy, staff?: { shiftStart?: string | null; shiftEnd?: string | null } | null): { start: string; end: string } {
  const shift = staffShift(policy, staff);
  return { start: shift.start, end: shift.end };
}

/**
 * Open items per agent (21 Nov fixes: "the agent with the fewest open items"):
 * open call tasks due by the end of today, missed calls they hold, and pending
 * follow-ups due by the end of today.
 */
export async function openItemCounts(prisma: PrismaService, staffIds: string[], now: Date): Promise<Map<string, number>> {
  const counts = new Map<string, number>(staffIds.map((id) => [id, 0]));
  if (staffIds.length === 0) return counts;
  const endOfToday = new Date(istDayStartUtc(now).getTime() + DAY_MS);
  const [tasks, callbacks, followUps] = await Promise.all([
    prisma.callTask.groupBy({ by: ['staffId'], where: { staffId: { in: staffIds }, status: 'open', dueAt: { lt: endOfToday } }, _count: { _all: true } }),
    prisma.callbackTask.groupBy({ by: ['assignedToStaffId'], where: { assignedToStaffId: { in: staffIds }, status: 'assigned' }, _count: { _all: true } }),
    prisma.followUpTask.groupBy({ by: ['assignedStaffId'], where: { assignedStaffId: { in: staffIds }, status: 'pending', dueAt: { lt: endOfToday } }, _count: { _all: true } }),
  ]);
  for (const t of tasks) counts.set(t.staffId, (counts.get(t.staffId) ?? 0) + t._count._all);
  for (const c of callbacks) if (c.assignedToStaffId) counts.set(c.assignedToStaffId, (counts.get(c.assignedToStaffId) ?? 0) + c._count._all);
  for (const f of followUps) if (f.assignedStaffId) counts.set(f.assignedStaffId, (counts.get(f.assignedStaffId) ?? 0) + f._count._all);
  return counts;
}

/**
 * Call agents on shift now: active, not locked, today's attendance day open
 * (logged in, not logged out, not a leave day) and, with the policy given,
 * inside their own shift (an agent on a later shift gets nothing before it
 * starts, nor after it ends). Sorted by staff code.
 */
export async function onShiftCallAgents(prisma: PrismaService, now: Date, among?: string[], policy?: ShiftPolicy | null): Promise<string[]> {
  const staff = await prisma.staff.findMany({
    where: {
      role: 'call_agent',
      status: 'active',
      lockedByStaffId: null,
      OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }],
      ...(among ? { id: { in: among } } : {}),
    },
    select: { id: true, shiftStart: true, shiftEnd: true },
    orderBy: { code: 'asc' },
  });
  if (staff.length === 0) return [];
  const days = await prisma.attendanceDay.findMany({
    where: { staffId: { in: staff.map((s) => s.id) }, date: istDateValue(now), loginAt: { not: null }, logoutAt: null, dayType: { not: 'leave' }, ...NOT_IN_START_OF_DAY },
    select: { staffId: true },
  });
  const open = new Set(days.map((d) => d.staffId));
  return staff.filter((s) => open.has(s.id) && (!policy || onShiftAt(now, shiftFor(s, policy)))).map((s) => s.id);
}

/**
 * Call agents working now for missed calls (owner, 20 Dec 2026): active, not locked, not an owner account, today's day
 * open (signed in, not logged out, not a leave day) and his shift not over yet (logged in early counts; someone who forgot
 * to log out does not). `ready` also leaves out anyone still in Start of day, as before for the hand-out.
 */
export async function workingCallAgents(prisma: PrismaService, now: Date, policy: ShiftPolicy, options: { ready?: boolean; among?: string[]; /** Every queue, not only the ones that take calls (the empty-queue bell). */ anyQueue?: boolean } = {}): Promise<string[]> {
  const staff = await prisma.staff.findMany({
    where: {
      role: 'call_agent',
      status: 'active',
      isOwnerAccount: false,
      // Work queues (21 Dec 2026): only people whose queue takes calls (Calls, Calls and chats).
      ...(options.anyQueue ? {} : { workQueue: { in: CALL_TAKING_QUEUES } }),
      lockedByStaffId: null,
      OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }],
      ...(options.among ? { id: { in: options.among } } : {}),
    },
    select: { id: true, shiftStart: true, shiftEnd: true },
    orderBy: { code: 'asc' },
  });
  if (staff.length === 0) return [];
  const days = await prisma.attendanceDay.findMany({
    where: {
      staffId: { in: staff.map((s) => s.id) },
      date: istDateValue(now),
      loginAt: { not: null },
      logoutAt: null,
      dayType: { not: 'leave' },
      ...(options.ready ? NOT_IN_START_OF_DAY : {}),
    },
    select: { staffId: true },
  });
  const open = new Set(days.map((d) => d.staffId));
  return staff.filter((s) => open.has(s.id) && beforeShiftEndAt(now, shiftFor(s, policy))).map((s) => s.id);
}

/** Active call agents (not owner accounts) who are not on a leave day today: the morning share-out divides by these. */
export async function callAgentsAtWorkToday(prisma: PrismaService, now: Date): Promise<number> {
  const ids = await activeCallAgents(prisma, now);
  if (ids.length === 0) return 0;
  const onLeave = await prisma.attendanceDay.count({ where: { staffId: { in: ids }, date: istDateValue(now), dayType: 'leave' } });
  return Math.max(0, ids.length - onLeave);
}

/** The one with the fewest open items; ties go to whoever was given work longest ago, then by the list order. */
export function fewestOpen(candidates: string[], counts: Map<string, number>, lastGiven: Map<string, Date | null> = new Map()): string | null {
  let best: string | null = null;
  for (const id of candidates) {
    if (best === null) {
      best = id;
      continue;
    }
    const a = counts.get(id) ?? 0;
    const b = counts.get(best) ?? 0;
    if (a < b) {
      best = id;
    } else if (a === b) {
      const ta = lastGiven.get(id)?.getTime() ?? 0;
      const tb = lastGiven.get(best)?.getTime() ?? 0;
      if (ta < tb) best = id;
    }
  }
  return best;
}

/**
 * In turn (owner, 17 Dec 2026): first missed call to agent 1, the next to agent 2, and so on, then back to agent 1. The
 * agent given work longest ago (never = first) goes next; ties by the list order (staff code). Open items do not count.
 */
export function nextInTurn(candidates: string[], lastGiven: Map<string, Date | null> = new Map()): string | null {
  let best: string | null = null;
  for (const id of candidates) {
    if (best === null) {
      best = id;
      continue;
    }
    const ta = lastGiven.get(id)?.getTime() ?? 0;
    const tb = lastGiven.get(best)?.getTime() ?? 0;
    if (ta < tb) best = id;
  }
  return best;
}

/** Active, unlocked call agents, by staff code: who a missed call goes to in turn when nobody is logged in. */
export async function activeCallAgents(prisma: PrismaService, now: Date): Promise<string[]> {
  const staff = await prisma.staff.findMany({
    // Owner, 18 Dec 2026: an owner account (no calling phone) never gets missed calls handed to it.
    where: { role: 'call_agent', status: 'active', isOwnerAccount: false, workQueue: { in: CALL_TAKING_QUEUES }, lockedByStaffId: null, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] },
    select: { id: true },
    orderBy: { code: 'asc' },
  });
  return staff.map((s) => s.id);
}

/**
 * Missed calls the software gave out (not a Team Lead's Assign or an agent's Take). Not called back by the time the
 * holder's shift is over (or he is moved to a queue that takes no calls), they go back to the pile (owner, 20 and 21 Dec 2026).
 */
export const AUTO_MISSED_CALL_REASONS = ['in_turn', 'in_turn_nobody_logged_in', 'morning_share', 'own_agent', 'same_caller', 'inbox_assign'];

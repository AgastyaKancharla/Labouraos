import type { Prisma } from '@prisma/client';

/**
 * A person whose employee record is made but whose joining day has not come ("Make employee record", owner decision
 * 15 Dec 2026). They have no login and no work yet, so they must not count on attendance, leave, payroll, work lists,
 * leaderboards or targets until the joining day. The rule lives here, once.
 */
const IST_OFFSET_MS = 330 * 60_000;

/** Today in India as a plain calendar day held at midnight UTC (how `Staff.joinedOn` is stored). */
export function istToday(now: Date = new Date()): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(`${ist.toISOString().slice(0, 10)}T00:00:00.000Z`);
}

/**
 * Prisma where-fragment for Staff: leaves out people who have not joined yet. Spread it into a Staff where (it uses `AND`).
 * Written with OR on purpose: a NOT over "joinedOn > today" would also drop people with no joining date (SQL null).
 */
export function notFutureJoiner(now: Date = new Date()): Prisma.StaffWhereInput {
  return { AND: [{ OR: [{ status: { not: 'pending_invite' } }, { joinedOn: null }, { joinedOn: { lte: istToday(now) } }] }] };
}

/** True while a not-yet-signed-in person's joining day is still ahead. */
export function isFutureJoiner(row: { status: string; joinedOn: Date | null }, now: Date = new Date()): boolean {
  return row.status === 'pending_invite' && row.joinedOn !== null && row.joinedOn.getTime() > istToday(now).getTime();
}

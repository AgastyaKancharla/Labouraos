import { Prisma } from '@prisma/client';

/**
 * Owner, 23 Dec 2026: "Who all we banned, remove them." A permanently banned job seeker (D11,
 * `ConductService.ban`) has `JobSeeker.status = 'banned'` and nothing else changes; this file is
 * the ONE place that says how every list, queue, hand-out, counter and report leaves them out.
 *
 *  - Staff lists, queues and counters add `NOT_BANNED_SEEKER` (or `hideBanned(where)`).
 *  - A model that points at a job seeker (an interview, a task, a chat) adds `SEEKER_NOT_BANNED`
 *    (required relation) or `OPTIONAL_SEEKER_NOT_BANNED` (relation may be empty).
 *  - Only the CEO's and Manager's "Banned" chip on the Job seekers list asks for `ONLY_BANNED_SEEKER`.
 *
 * Money records (payments, receipts, invoices, refunds, the ban rows themselves) never use it: they
 * stay visible to Finance and the CEO exactly as before. `not-banned.spec.ts` fails when a file that
 * lists job seekers neither uses this helper nor is on its reviewed list.
 */
export const BANNED_STATUS = 'banned';

/** A job seeker who is not (permanently) banned. */
export const NOT_BANNED_SEEKER = { status: { not: BANNED_STATUS } } satisfies Prisma.JobSeekerWhereInput;

/** Only banned job seekers: the CEO's / Manager's "Banned" chip, nowhere else. */
export const ONLY_BANNED_SEEKER = { status: BANNED_STATUS } satisfies Prisma.JobSeekerWhereInput;

/** For a model whose `jobSeeker` relation is required (an interview, a payment...): his job seeker is not banned. */
export const SEEKER_NOT_BANNED = { jobSeeker: { is: NOT_BANNED_SEEKER } };

/** For a model whose job seeker is optional (a task, a chat, a missed call): a row with none stays, a banned one goes. */
export const OPTIONAL_SEEKER_NOT_BANNED = { OR: [{ jobSeekerId: null }, { jobSeeker: { is: NOT_BANNED_SEEKER } }] };

/** `where` AND not banned (never overwrites a `status` already in `where`). */
export function hideBanned(where?: Prisma.JobSeekerWhereInput | null): Prisma.JobSeekerWhereInput {
  return where ? { AND: [where, NOT_BANNED_SEEKER] } : { ...NOT_BANNED_SEEKER };
}

/** True for a job seeker row that is permanently banned. */
export function isBanned(row: { status?: string | null } | null | undefined): boolean {
  return row?.status === BANNED_STATUS;
}

/** Drops banned rows from a list read with a `status` field. */
export function withoutBanned<T extends { status?: string | null }>(rows: T[]): T[] {
  return rows.filter((row) => !isBanned(row));
}

import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { notBannedCaller } from '../../common/banned/banned-callers';
import { lastTen, notCalledBackWhere } from './missed-call-days';

/**
 * "Missed calls waiting" is ONE number everywhere (owner, 27 Dec 2026): different PEOPLE (last 10 digits) whose missed call
 * nobody has called back yet, over all days. Three screens showed three numbers before (rings 2,188 on Home, rings nobody holds
 * 213 on the Calls menu badge, people 946 on the Calls screen). Home, the Calls menu badge and the Calls screen all ask here.
 *
 * A ring is one missed call; a person who rang five times is five rings and one person. A banned person's missed calls are in
 * none of it (23 Dec 2026). Nothing here reads the call records: a missed call is a callback task whether or not a call record
 * was saved for it.
 */
export interface MissedWaiting {
  /** Different people still waiting for a call back, all days. */
  people: number;
  /** The rings those people made (every open missed call). */
  rings: number;
  /** Of those people, the ones who rang on the IST day of `now`. */
  peopleToday: number;
}

async function distinctPeople(prisma: Pick<PrismaService, 'callbackTask'>, where: Prisma.CallbackTaskWhereInput): Promise<{ people: number; rings: number }> {
  const groups = await prisma.callbackTask.groupBy({ by: ['phone'], where, _count: { _all: true } });
  return { people: new Set(groups.map((g) => lastTen(g.phone))).size, rings: groups.reduce((sum, g) => sum + g._count._all, 0) };
}

/** Every missed call still waiting (pending or with an agent), as people and rings. */
export async function missedWaiting(prisma: Pick<PrismaService, 'callbackTask' | 'jobSeeker'>, now: Date): Promise<MissedWaiting> {
  const waiting = notCalledBackWhere(now);
  const banned = await notBannedCaller(prisma);
  const [all, today] = await Promise.all([distinctPeople(prisma, { AND: [waiting.allDays, banned] }), distinctPeople(prisma, { AND: [waiting.today, banned] })]);
  return { people: all.people, rings: all.rings, peopleToday: today.people };
}

/** Missed calls that came in during a period (waiting or already called back): people and rings. */
export async function missedInPeriod(prisma: Pick<PrismaService, 'callbackTask' | 'jobSeeker'>, range: { from: Date; to: Date }): Promise<{ people: number; rings: number }> {
  const banned = await notBannedCaller(prisma);
  return distinctPeople(prisma, { AND: [{ createdAt: { gte: range.from, lte: range.to } }, banned] });
}

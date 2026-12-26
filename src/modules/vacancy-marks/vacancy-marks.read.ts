import { PrismaService } from '../../common/prisma/prisma.service';
import { istDateValue } from '../telephony/call-agent-load';
import { FINAL_CALL_STATUSES } from '../call/call-status';
import { triesSummary, TriesSummary } from './vacancy-marks.rules';

/**
 * What the lists read from the marks (owner, 26 Dec 2026). One batch per page, never a query per row. Matches, the
 * shortlist and "jobs for a person" all call these, so a removed person is out of every list the same way.
 */
type Db = Pick<PrismaService, 'vacancyMatchMark' | 'callRecord'>;

/** Older test doubles of the client have no such delegate: then nothing is marked (the same habit as the erasure code). */
const hasMarks = (db: object) => Boolean((db as Partial<PrismaService>).vacancyMatchMark);

/** People taken off ONE vacancy's list ("not for this job", still live): vacancyId -> job seeker ids. */
export async function loadRemovedPeople(db: Pick<PrismaService, 'vacancyMatchMark'>, where: { vacancyIds?: string[]; jobSeekerIds?: string[] }): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (!hasMarks(db) || (where.vacancyIds && where.vacancyIds.length === 0)) return out;
  const rows = await db.vacancyMatchMark.findMany({
    where: {
      kind: 'not_for_job',
      liftedAt: null,
      ...(where.vacancyIds ? { vacancyId: { in: where.vacancyIds } } : {}),
      ...(where.jobSeekerIds ? { jobSeekerId: { in: where.jobSeekerIds } } : {}),
    },
    select: { vacancyId: true, jobSeekerId: true },
  });
  for (const row of rows) out.set(row.vacancyId, (out.get(row.vacancyId) ?? new Set<string>()).add(row.jobSeekerId));
  return out;
}

/** "Not looking now": job seekers hidden from every vacancy list until their date (the date itself still hidden). */
export async function loadHiddenSeekerIds(db: Pick<PrismaService, 'vacancyMatchMark'>, now: Date): Promise<Set<string>> {
  if (!hasMarks(db)) return new Set();
  const rows = await db.vacancyMatchMark.findMany({
    where: { kind: 'not_looking', liftedAt: null, untilDate: { gte: istDateValue(now) } },
    select: { jobSeekerId: true },
  });
  return new Set(rows.map((r) => r.jobSeekerId));
}

export const pairKey = (vacancyId: string, jobSeekerId: string) => `${vacancyId}|${jobSeekerId}`;

/**
 * Tries for each (vacancy, person) pair that has any: every no-answer mark, plus every unanswered call placed about that
 * vacancy, each once (a call named by a mark counts once). Counted only since the person last answered or showed interest or
 * asked for a call back (an answered call about this vacancy, or a live interested / call-back mark), so a person who picks up
 * starts again. Two reads for a whole page of vacancies; sparse (only pairs with a try come back), keyed by `pairKey`.
 */
export async function loadTries(db: Db, vacancyIds: readonly string[], jobSeekerIds?: readonly string[]): Promise<Map<string, TriesSummary>> {
  const out = new Map<string, TriesSummary>();
  if (!hasMarks(db) || vacancyIds.length === 0 || (jobSeekerIds && jobSeekerIds.length === 0)) return out;
  const people = jobSeekerIds ? { in: [...jobSeekerIds] } : undefined;
  const [marks, calls] = await Promise.all([
    db.vacancyMatchMark.findMany({
      where: { vacancyId: { in: [...vacancyIds] }, ...(people ? { jobSeekerId: people } : {}), kind: { in: ['no_answer', 'interested', 'call_back'] }, liftedAt: null },
      select: { vacancyId: true, jobSeekerId: true, kind: true, createdAt: true, callRecordId: true },
    }),
    db.callRecord.findMany({
      where: { subjectType: 'job_seeker', ...(people ? { subjectId: people } : {}), relatedType: 'vacancy', relatedId: { in: [...vacancyIds] } },
      select: { id: true, subjectId: true, relatedId: true, answered: true, providerStatus: true, startedAt: true, createdAt: true },
    }),
  ]);
  const keys = new Set<string>([
    ...marks.map((m) => pairKey(m.vacancyId, m.jobSeekerId)),
    ...calls.flatMap((c) => (c.subjectId && c.relatedId ? [pairKey(c.relatedId, c.subjectId)] : [])),
  ]);
  for (const key of keys) {
    const [vacancyId, jobSeekerId] = key.split('|');
    const mine = marks.filter((m) => m.vacancyId === vacancyId && m.jobSeekerId === jobSeekerId);
    const myCalls = calls.filter((c) => c.subjectId === jobSeekerId && c.relatedId === vacancyId);
    const answeredAt = [
      ...mine.filter((m) => m.kind !== 'no_answer').map((m) => m.createdAt),
      ...myCalls.filter((c) => c.answered).map((c) => c.startedAt ?? c.createdAt),
    ].reduce<number>((best, at) => Math.max(best, at.getTime()), 0);
    const named = new Set(mine.filter((m) => m.callRecordId).map((m) => m.callRecordId));
    const attempts: Array<{ at: Date }> = [
      ...mine.filter((m) => m.kind === 'no_answer').map((m) => ({ at: m.createdAt })),
      ...myCalls
        .filter((c) => !c.answered && (FINAL_CALL_STATUSES as readonly string[]).includes(c.providerStatus) && !named.has(c.id))
        .map((c) => ({ at: c.startedAt ?? c.createdAt })),
    ].filter((a) => a.at.getTime() > answeredAt);
    if (attempts.length > 0) out.set(key, triesSummary(attempts));
  }
  return out;
}

/**
 * The live "interested" and "call back" marks (the chips on a person's row). Sparse: only pairs that have one.
 * "Not for this job" and "not looking now" take the person off the list, so they are read by the two loaders above.
 */
export async function loadLiveMarks(db: Pick<PrismaService, 'vacancyMatchMark'>, vacancyIds: readonly string[], jobSeekerIds?: readonly string[]) {
  if (!hasMarks(db) || vacancyIds.length === 0 || (jobSeekerIds && jobSeekerIds.length === 0)) return [];
  return db.vacancyMatchMark.findMany({
    where: { vacancyId: { in: [...vacancyIds] }, ...(jobSeekerIds ? { jobSeekerId: { in: [...jobSeekerIds] } } : {}), liftedAt: null, kind: { in: ['interested', 'call_back'] } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, vacancyId: true, jobSeekerId: true, kind: true, reason: true, untilDate: true, callBackAt: true, staffId: true, createdAt: true },
  });
}

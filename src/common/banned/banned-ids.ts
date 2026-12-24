import { PrismaService } from '../prisma/prisma.service';
import { BANNED_STATUS } from './not-banned';

/**
 * The ids among `jobSeekerIds` that belong to a permanently banned job seeker. For rows that point at a person by
 * `subjectType` + `subjectId` (follow-up tasks, call tasks, chats, inbox rows...) where a Prisma relation filter
 * is not possible: read the ids once, drop the rows with `withoutBannedSubjects`.
 */
export async function bannedSeekerIds(prisma: Pick<PrismaService, 'jobSeeker'>, jobSeekerIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(jobSeekerIds.filter(Boolean))];
  if (!ids.length) return new Set();
  const rows = await prisma.jobSeeker.findMany({ where: { id: { in: ids }, status: BANNED_STATUS }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}

/** Drops the rows about a banned job seeker (`subjectType` 'job_seeker' and an id in `banned`). */
export function withoutBannedSubjects<T extends { subjectType?: string | null; subjectId?: string | null }>(rows: T[], banned: Set<string>): T[] {
  if (!banned.size) return rows;
  return rows.filter((row) => !(row.subjectType === 'job_seeker' && row.subjectId && banned.has(row.subjectId)));
}

/** One call: the rows without those about a banned job seeker. */
export async function hideBannedSubjects<T extends { subjectType?: string | null; subjectId?: string | null }>(prisma: Pick<PrismaService, 'jobSeeker'>, rows: T[]): Promise<T[]> {
  const seekerIds = rows.filter((r) => r.subjectType === 'job_seeker' && r.subjectId).map((r) => r.subjectId as string);
  return withoutBannedSubjects(rows, await bannedSeekerIds(prisma, seekerIds));
}

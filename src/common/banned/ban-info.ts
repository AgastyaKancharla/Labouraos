import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface BanInfo {
  category: string;
  bannedAt: Date;
}

type Client = Pick<PrismaService, 'permanentBan'> | Prisma.TransactionClient;

/**
 * The live (not lifted) ban behind each banned job seeker: the ban made on him, or on another profile of
 * the same person that covered him (M9, `PermanentBan.coveredProfiles`). Category and date only: the reason
 * text, the hashes and who banned stay on the ban screens. Bans are few, so this reads them all once.
 */
export async function liveBanInfoOf(prisma: Client, jobSeekerIds: string[]): Promise<Map<string, BanInfo>> {
  const out = new Map<string, BanInfo>();
  if (!jobSeekerIds.length) return out;
  const wanted = new Set(jobSeekerIds);
  const bans = await prisma.permanentBan.findMany({
    where: { liftedAt: null },
    select: { subjectType: true, subjectId: true, category: true, bannedAt: true, coveredProfiles: true },
    orderBy: { bannedAt: 'asc' },
  });
  for (const ban of bans) {
    const covered = Array.isArray(ban.coveredProfiles) ? (ban.coveredProfiles as unknown as Array<{ subjectType?: string; subjectId?: string }>) : [];
    const ids = new Set<string>(covered.filter((p) => p?.subjectType === 'job_seeker' && typeof p.subjectId === 'string').map((p) => p.subjectId as string));
    if (ban.subjectType === 'job_seeker') ids.add(ban.subjectId);
    for (const id of ids) if (wanted.has(id)) out.set(id, { category: ban.category, bannedAt: ban.bannedAt });
  }
  return out;
}

import type { PrismaService } from '../../common/prisma/prisma.service';

/**
 * "Is this person still in the registration?" (owner, 10 Dec 2026, 21:23: "we will check if the app is
 * opened or not for that particular number"). The last sign of them, whatever it was:
 *
 * - a step moving (the record made, consent, selfie, a payment try, an ID check try, terms);
 * - the Laboura app: any signed-in request from an account linked to the record
 *   (CustomerAccount.lastSeenAt, written by the customer guard at most once a minute);
 * - their registration page: any request on one of their links (PublicLink.lastSeenAt, at most once a
 *   minute), or a link being made for them.
 *
 * A reminder goes only once this is older than the idle wait (journey-idle.ts).
 */

type Dated = Date | null | undefined;

export function latest(...dates: Dated[]): Date | null {
  let best: Date | null = null;
  for (const d of dates) if (d && (!best || d.getTime() > best.getTime())) best = d;
  return best;
}

/** The newest app activity of any account linked to this record (job seeker, business or partner). */
export async function appLastSeenAt(prisma: PrismaService, subjectType: string, subjectId: string): Promise<Date | null> {
  const where = subjectType === 'job_seeker'
    ? { jobSeekerId: subjectId }
    : subjectType === 'business'
      ? { businessId: subjectId }
      : subjectType === 'referral'
        ? { referralId: subjectId }
        : null;
  if (!where) return null;
  const profiles = await prisma.customerProfile.findMany({
    where: { ...where, status: 'active' },
    select: { account: { select: { lastSeenAt: true } } },
    take: 20,
  });
  return latest(...profiles.map((p) => p.account?.lastSeenAt ?? null));
}

/** The newest link-page activity (or link made) on any of this record's public links. */
export async function linkLastSeenAt(prisma: PrismaService, subjectType: string, subjectId: string): Promise<Date | null> {
  const links = await prisma.publicLink.findMany({
    where: { subjectType, subjectId },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true, lastSeenAt: true, openedAt: true, usedAt: true },
    take: 20,
  });
  return latest(...links.flatMap((l) => [l.createdAt, l.lastSeenAt, l.openedAt, l.usedAt]));
}

/** The last sign of a job seeker in his registration (steps, app, link page). */
export async function jobSeekerLastActivityAt(
  prisma: PrismaService,
  seeker: { id: string; createdAt?: Date | null; photoTakenAt?: Date | null; paymentReceivedAt?: Date | null },
): Promise<Date | null> {
  const [consent, payment, idCheck, app, link] = await Promise.all([
    prisma.consent.findFirst({ where: { subjectType: 'job_seeker', subjectId: seeker.id }, orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } }),
    prisma.payment.findFirst({ where: { jobSeekerId: seeker.id }, orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } }),
    prisma.identityVerification.findFirst({ where: { jobSeekerId: seeker.id }, orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } }),
    appLastSeenAt(prisma, 'job_seeker', seeker.id),
    linkLastSeenAt(prisma, 'job_seeker', seeker.id),
  ]);
  return latest(seeker.createdAt, seeker.photoTakenAt, seeker.paymentReceivedAt, consent?.updatedAt, payment?.updatedAt, idCheck?.updatedAt, app, link);
}
